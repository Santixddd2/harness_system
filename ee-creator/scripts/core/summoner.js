const fs = require("node:fs");
const path = require("node:path");
const { randomUUID } = require("node:crypto");
const core = require("./core");
const { reviewSAT, executeSAT } = require("./sat");
const Threads = require("./threads");
const modelManager = require("../model_manager/main");

const productionMemory = path.join(__dirname, "memories");

function safeEvidence(value) {
  const secrets = Object.entries(process.env).filter(([key, secret]) =>
    /KEY|TOKEN|SECRET|PASSWORD|CREDENTIAL/i.test(key) && secret?.length >= 4).map(([, secret]) => secret);
  const clean = JSON.stringify(value, (key, data) => {
    if (/^(authorization|api[-_]?key|access[-_]?token|refresh[-_]?token|password|secret|credentials)$/i.test(key)) {
      return "[redacted]";
    }
    if (typeof data !== "string") return data;
    for (const secret of secrets) data = data.split(secret).join("[redacted]");
    return data.replace(/(Bearer\s+)[A-Za-z0-9._~-]+/gi, "$1[redacted]").replace(/\bsk-[A-Za-z0-9_-]{12,}\b/g, "[redacted]");
  });
  return clean === undefined ? undefined : JSON.parse(clean);
}

function configuration(config) {
  const thread = config.general_configurations?.threads ?? {};
  const role = config.permissions_per_role?.implementation ?? config.permissons_per_rol?.implementation;
  const result = {
    mode: thread.mode ?? "monothread",
    max_tries: thread.max_tries ?? 3,
    max_concurrency: thread.max_concurrency ?? 1,
    timeout_ms: thread.timeout_ms ?? 300000,
    sat_timeout_ms: thread.sat_timeout_ms ?? 60000,
    provider: thread.provider ?? "openai",
    model: process.env.HAKU_MODEL || thread.model || null,
    reasoning_effort: thread.reasoning_effort ?? "medium",
    permissions: { sandbox_mode: role?.sandbox_mode ?? config.permissions?.sandbox_mode ?? "workspace-write" },
    repository: process.env.HAKU_REPOSITORY || config.repository
  };
  for (const key of ["max_tries", "max_concurrency", "timeout_ms", "sat_timeout_ms"]) {
    if (!Number.isSafeInteger(result[key]) || result[key] < 1) throw new Error(key + " must be a positive integer");
  }
  if (!["monothread", "multithread"].includes(result.mode) ||
    !["openai", "deepseek"].includes(result.provider) ||
    !["read-only", "workspace-write"].includes(result.permissions.sandbox_mode)) {
    throw new Error("Unsupported EE mode, provider or sandbox permission");
  }
  return result;
}

function attempts(memory) {
  return [
    ...Object.entries(memory.tasks).flatMap(([module_id, task]) => task.history.map((attempt) => ({ module_id, ...attempt }))),
    ...(memory.retired_tasks ?? []).flatMap(({ module_id, task }) => task.history.map((attempt) => ({ module_id, ...attempt })))
  ].sort((a, b) => b.sequence - a.sequence);
}

function attemptSummary(record) {
  if (!record) return null;
  const { module_id, status, attempts_used, attempts_remaining, thread_id, feedback } = record;
  return { module_id, status, attempts_used, attempts_remaining, thread_id, last_feedback: feedback };
}

function newTask(previous, component, maxAttempts) {
  return {
    status: "pending", revision: (previous?.revision ?? 0) + 1, context_signature: component.context,
    attempts_used: 0, max_attempts: maxAttempts, attempts_remaining: maxAttempts,
    thread_id: null, provider: null, model: null, reasoning_effort: null,
    last_reasoning_summary: null, last_feedback: null, blocked_by: [],
    sat: previous?.sat ? { ...previous.sat, status: "obsolete", last_result: null } : null,
    sat_reviews: previous?.sat_reviews ?? [], history: previous?.history ?? [], revalidations: previous?.revalidations ?? []
  };
}

function executionStatus(states) {
  return states.includes("running") ? "running" :
    states.every((status) => status === "completed") ? "completed" :
    states.includes("completed") ? "partial" :
    states.includes("blocked") ? "blocked" : states.includes("failed") ? "failed" : "incomplete";
}

class Summoner {
  constructor(config, { memoryDirectory = productionMemory, adapter } = {}) {
    this.config = configuration(config);
    this.memoryDirectory = memoryDirectory;
    this.adapter = adapter;
    this.paused = new Map();
    this.handoffs = new Map();
    this.active = new Map();
  }

  static getMemory(route, limit, folder = productionMemory) {
    const file = core.memoryFile(folder, route);
    if (!fs.existsSync(file)) throw new Error("No execution memory found for " + route);
    const memory = core.readJson(file);
    const records = attempts(memory);
    if (limit === undefined) return { ok: true, ...memory, records };
    const tasks = Object.fromEntries(Object.entries(memory.tasks).map(([id, task]) => {
      const { history, revalidations, sat_reviews, ...state } = task;
      return [id, state];
    }));
    return { ok: true, harness_route: route, status: memory.status, mode: memory.mode, current_tasks: memory.current_tasks,
      tasks, records: records.slice(0, limit), last_successfully_completed_module: memory.last_completion ?? null };
  }

  async execute(route, { pendingOnly = false } = {}) {
    this.route = route;
    this.cs = core.loadCS(route);
    const pending = pendingOnly ? core.readPendingChanges(this.cs) : null;
    if (pending && !pending.groups.size) return this.pendingResult(pending.file);
    fs.mkdirSync(this.memoryDirectory, { recursive: true, mode: 0o700 });
    const lock = path.join(this.memoryDirectory, "." + core.sha256(route) + ".lock");
    return core.withLock(lock, async () => {
      core.withLock(this.memoryDirectory, () => this.openMemory(), { blocking: true, directoryLock: true });
      if (pending) {
        const completed = this.memory.completed_pending_changes ?? {};
        this.pendingGroups = new Map([...pending.groups].map(([id, changes]) => [
          id, changes.filter((change) => !Object.hasOwn(completed, change.id))
        ]).filter(([, changes]) => changes.length));
        if (!this.pendingGroups.size) return this.pendingResult(pending.file);
        this.scope = new Set();
        for (const id of this.pendingGroups.keys()) {
          this.scope.add(id);
          for (const prerequisite of this.cs.modules.get(id).ancestors) this.scope.add(prerequisite);
        }
      }
      this.reconcile();
      try {
        await this.schedule();
      } finally {
        await Promise.allSettled(this.active.values());
        this.refreshStatus();
        if (pending) this.recordCompletedChanges();
        this.save();
      }
      const { memory } = this;
      const status = this.scope ? executionStatus([...this.scope].map((id) => memory.tasks[id].status)) : memory.status;
      const lastAttempt = attempts(memory).find((attempt) => !this.scope || this.scope.has(attempt.module_id));
      const lastCompletion = !this.scope || this.scope.has(memory.last_completion?.module_id) ? memory.last_completion : null;
      return { ok: status === "completed", harness_route: route, status,
        last_executed_module: attemptSummary(lastAttempt),
        last_successfully_completed_module: lastCompletion ?? null,
        tasks: Object.fromEntries(Object.entries(memory.tasks).filter(([id]) => !this.scope || this.scope.has(id)).map(([id, task]) => [id, {
          status: task.status, blocked_by: task.blocked_by, attempts_remaining: task.attempts_remaining,
          implementation_commit: task.implementation_commit ?? null, feedback: task.last_feedback
        }])), sat_handoffs: [...this.handoffs.values()].filter(({ module_id }) => !this.scope || this.scope.has(module_id)),
        ...(pending && { pending_file: pending.file, changes: this.pendingSummary() }) };
    });
  }

  pendingResult(file) {
    return { ok: true, status: "no_pending_changes", harness_route: this.route, pending_file: file, changes: [] };
  }

  pendingSummary() {
    return [...this.pendingGroups].flatMap(([id, changes]) => changes.map(({ id: changeId, specifications }) => ({
      id: changeId, module: id, specifications,
      status: Object.hasOwn(this.memory.completed_pending_changes ?? {}, changeId) ? "implemented" : "pending"
    })));
  }

  recordCompletedChanges() {
    const completed = Object.assign(Object.create(null), this.memory.completed_pending_changes);
    for (const [id, changes] of this.pendingGroups) {
      const task = this.memory.tasks[id];
      if (task.status !== "completed") continue;
      for (const change of changes) {
        completed[change.id] = { module: id, implementation_commit: task.implementation_commit };
      }
    }
    this.memory.completed_pending_changes = completed;
  }

  openMemory() {
    this.file = core.memoryFile(this.memoryDirectory, this.route);
    if (fs.existsSync(this.file)) {
      this.memory = core.readJson(this.file);
      if (this.memory.harness_route !== this.route || this.memory.schema_version !== 1 ||
        !/^ee-[0-9a-f-]{36}$/.test(this.memory.execution_id) || !this.memory.tasks || !this.memory.threads) {
        throw new Error("Invalid execution memory");
      }
      this.memory.tasks = Object.assign(Object.create(null), this.memory.tasks);
      if (this.config.repository && core.repositoryFor(this.route, this.config.repository) !== this.memory.repository) {
        throw new Error("Configured repository differs from the recorded Harness repository");
      }
    } else {
      const repository = core.repositoryFor(this.route, this.config.repository);
      this.memory = {
        harness_route: this.route, signatures: {}, schema_version: 1, execution_id: "ee-" + randomUUID(),
        repository, base_commit: core.git(repository, "rev-parse", "HEAD"), mode: this.config.mode,
        status: "pending", current_tasks: [], sequence: 0, tasks: Object.create(null), threads: {}, retired_tasks: []
      };
      this.save();
    }
    this.memory.mode = this.config.mode;
  }

  save() {
    this.memory.current_tasks = Object.keys(this.memory.tasks).filter((id) => this.memory.tasks[id].status === "running");
    this.memory.signatures = {
      algorithm: "sha256", harness: this.cs.harnessSignature, graph: this.cs.graphSignature,
      modules: Object.fromEntries(this.cs.order.map((id) => {
        const component = this.cs.modules.get(id);
        const task = this.memory.tasks[id];
        return [id, { specification: component.own, context: component.context, sat_version: task?.sat?.version ?? null,
          sat_signature: task?.sat?.signature ?? null }];
      }))
    };
    core.writeMemory(this.file, this.memory);
  }

  reconcile() {
    const { tasks } = this.memory;
    for (const [id, task] of Object.entries(tasks)) {
      if (task.status === "running") {
        const record = task.history.at(-1);
        if (record?.status === "running" || record?.sat_pending) Object.assign(record, {
          status: "failed", cause: "interrupted", sat_pending: false,
          feedback: "Execution interrupted", finished_at: core.now()
        });
        task.status = "pending";
        task.last_feedback = "Execution interrupted. The previous worktree is retained for inspection.";
        task.workspace = null;
        task.workspace_base = null;
        task.awaiting_sat = false;
        task.implementation_commit = null;
        task.last_tree = null;
      }
      if (!this.cs.modules.has(id)) {
        this.memory.retired_tasks.push({ module_id: id, task });
        delete tasks[id];
      }
    }
    for (const id of this.cs.order) {
      const component = this.cs.modules.get(id);
      const old = tasks[id];
      const queued = this.pendingGroups?.get(id);
      const contextChanged = old?.context_signature !== component.context;
      const newChanges = queued?.some(({ id: changeId }) => !old?.pending_change_ids?.includes(changeId));
      if (contextChanged || newChanges) {
        tasks[id] = newTask(old, component, this.config.max_tries);
        const prior = old?.implementation_commit ?? old?.previous_implementation_commit;
        if (prior) tasks[id].previous_implementation_commit = prior;
        if (queued) {
          tasks[id].pending_change_ids = queued.map((change) => change.id);
          if (!contextChanged && old?.sat?.version) tasks[id].minimum_sat_version = old.sat.version + 1;
        }
      } else if (!Number.isSafeInteger(old.attempts_used) || !Number.isSafeInteger(old.max_attempts) ||
        old.attempts_used < 0 || old.attempts_used > old.max_attempts ||
        old.attempts_remaining !== old.max_attempts - old.attempts_used) {
        throw new Error("Invalid attempt budget in memory for " + id);
      }
      this.refreshSAT(component, tasks[id]);
    }
    this.save();
  }

  refreshSAT(component, task) {
    const { active, handoff } = reviewSAT(this.cs, component, task.sat, task.minimum_sat_version);
    if (handoff) {
      this.handoffs.set(component.id, { ...handoff, reason: safeEvidence(handoff.reason) });
      if (task.sat) task.sat.status = "review_required";
      return;
    }
    if (active !== task.sat) {
      task.sat_reviews.push(safeEvidence({ version: active.version, signature: active.signature, reason: active.reason,
        context_signature: active.context_signature, reviewed_at: core.now() }));
      if (task.workspace && (task.implementation_commit || task.last_tree)) task.awaiting_sat = true;
      task.sat = { ...active, reason: safeEvidence(active.reason) };
      if (task.status === "completed") task.status = "pending";
    } else if (active.status === "review_required") {
      active.status = "pending";
      if (task.implementation_commit) task.awaiting_sat = true;
    }
  }

  refreshStatus() {
    const { tasks } = this.memory;
    for (const id of this.cs.order) {
      const task = tasks[id];
      if (task.status === "running") continue;
      const component = this.cs.modules.get(id);
      task.blocked_by = component.dependencies.filter((dep) => tasks[dep].status !== "completed");
      if (task.blocked_by.length || this.handoffs.has(id) || this.paused.has(id)) {
        task.status = "blocked";
        task.last_feedback = this.handoffs.get(id)?.reason ?? this.paused.get(id) ??
          "Waiting for accepted dependencies: " + task.blocked_by.join(", ");
      } else if (task.implementation_commit && !task.awaiting_sat &&
        component.ancestors.every((dep) => task.dependency_commits?.[dep] === tasks[dep].implementation_commit)) {
        task.status = "completed";
        task.last_feedback = "All acceptance tests passed.";
      } else {
        task.status = task.attempts_remaining || task.awaiting_sat || task.implementation_commit ? "pending" : "failed";
      }
    }
    const states = Object.values(tasks).map((task) => task.status);
    this.memory.status = executionStatus(states);
  }

  async schedule() {
    const concurrency = this.config.mode === "monothread" ? 1 : this.config.max_concurrency;
    const exhaustedChecked = new Set();
    while (true) {
      this.refreshStatus();
      for (const id of this.cs.order) {
        if (this.active.size >= concurrency) break;
        if (this.scope && !this.scope.has(id)) continue;
        const task = this.memory.tasks[id];
        if (this.active.has(id) || !["pending", "failed"].includes(task.status)) continue;
        if (task.status === "failed") {
          if (!task.workspace || exhaustedChecked.has(id)) continue;
          exhaustedChecked.add(id);
          try { task.awaiting_sat = core.snapshot(task) !== task.last_tree && Boolean(task.last_tree); }
          catch (error) { this.paused.set(id, safeEvidence(error.message)); }
          if (!task.awaiting_sat) continue;
        }
        const execution = this.perform(this.cs.modules.get(id), task)
          .finally(() => this.active.delete(id));
        this.active.set(id, execution);
      }
      if (!this.active.size) break;
      await Promise.race(this.active.values());
    }
  }

  prepareWorkspace(component, task) {
    const dependencies = Object.fromEntries(component.ancestors.map((id) => [id, this.memory.tasks[id].implementation_commit]));
    const seed = this.scope ? task.previous_implementation_commit : undefined;
    if (task.workspace && JSON.stringify(task.dependency_commits) !== JSON.stringify(dependencies)) {
      const previous = task.implementation_commit;
      const next = { ...task, workspace: null, workspace_base: null };
      core.workspaceFor(this.memory, component, next, previous ?? seed);
      task.workspace = next.workspace;
      task.workspace_base = next.workspace_base;
      task.awaiting_sat = Boolean(previous);
      task.implementation_commit = null;
      task.last_tree = null;
    }
    core.workspaceFor(this.memory, component, task, seed);
    task.dependency_commits = dependencies;
  }

  reserve(task, thread) {
    task.attempts_used++;
    task.attempts_remaining = task.max_attempts - task.attempts_used;
    Object.assign(task, { thread_id: thread.id, provider: this.config.provider,
      model: this.config.model, reasoning_effort: this.config.reasoning_effort });
    const record = {
      revision: task.revision, sequence: ++this.memory.sequence, attempt: task.attempts_used,
      attempts_used: task.attempts_used, max_attempts: task.max_attempts, attempts_remaining: task.attempts_remaining,
      thread_id: thread.id, provider: task.provider, model: task.model, reasoning_effort: task.reasoning_effort,
      workspace: task.workspace, status: "running", reasoning_summary: null, feedback: null, sat_version: task.sat.version,
      reserved_sat_version: task.sat.version, sat_result: null, started_at: core.now(), finished_at: null
    };
    task.history.push(record);
    this.save();
    return record;
  }

  async perform(component, task) {
    const id = component.id;
    let record = task.awaiting_sat && task.history.at(-1)?.sat_pending ? task.history.at(-1) : null;
    let phase = "workspace";
    try {
      this.prepareWorkspace(component, task);
      if (!task.awaiting_sat) {
        if (!task.attempts_remaining) throw new Error("Attempt budget exhausted. Correct the candidate or approve revised requirements.");
        phase = "provider";
        this.threads ??= new Threads(this.config, this.adapter ?? modelManager(this.config), this.memory.threads);
        const [key, thread] = this.threads.forModule(id);
        const queued = this.pendingGroups?.get(id);
        const pending = queued ? core.pendingContext(this.cs, this.memory, component, task, queued) : null;
        task.status = "running";
        this.memory.status = "running";
        record = this.reserve(task, thread);
        phase = "implementation";
        const result = await thread.implement({
          module_id: id, markdown: component.markdown, z: component.z,
          architecture: { markdown: this.cs.architecture.markdown, z: this.cs.architecture.z },
          dependencies: component.ancestors.map((dep) => ({ module_id: dep, commit: task.dependency_commits[dep] })),
          previous_feedback: task.last_feedback, workspace: task.workspace,
          previous_technical_summary: task.last_reasoning_summary,
          previous_sat_result: task.sat.last_result,
          attempt: task.attempts_used, attempts_remaining: task.attempts_remaining,
          ...(pending && { pending })
        });
        this.memory.threads[key] = { id: thread.id, session: thread.session, provider: this.config.provider,
          model: this.config.model, reasoning_effort: this.config.reasoning_effort };
        task.last_reasoning_summary = record.reasoning_summary = safeEvidence(result.reasoning_summary);
        task.last_feedback = record.feedback = safeEvidence(result.feedback);
        if (result.status === "failed") {
          task.last_tree = core.snapshot(task);
          Object.assign(record, { status: "failed", cause: "implementation", finished_at: core.now() });
          task.status = "pending";
          return;
        }
        task.awaiting_sat = record.sat_pending = true;
      }

      phase = "sat";
      task.status = "running";
      this.memory.status = "running";
      this.save();
      const before = core.snapshot(task);
      core.assertProtected(this.cs, this.memory, task);
      const raw = await executeSAT(this.cs, component, task.sat, task.workspace, this.config.sat_timeout_ms);
      const result = { ...raw, results: raw.results.map(({ status, ...evidence }) => ({ ...safeEvidence(evidence), status })) };
      if (core.snapshot(task) !== before) throw new Error("SAT changed the tracked candidate tree during verification");
      if (core.loadCS(this.route).harnessSignature !== this.cs.harnessSignature) throw new Error("CS changed during execution");
      task.sat.last_result = result;
      task.sat.status = result.status;
      task.last_tree = before;
      task.awaiting_sat = false;
      task.last_feedback = result.status === "passed" ? "All acceptance tests passed." :
        result.results.filter((test) => test.status === "failed").map((test) =>
          test.requirement_id + " " + (test.feedback || test.property)).join("\n");
      task.status = result.status === "passed" ? "completed" : "failed";
      if (result.status === "passed") {
        if (!task.implementation_commit || task.accepted_tree !== before) {
          task.implementation_commit = core.accept(this.memory, task, id, before);
          task.accepted_tree = before;
        }
        const { attempts_used, attempts_remaining, thread_id } = task;
        this.memory.last_completion = { module_id: id, status: "completed", attempts_used, attempts_remaining,
          thread_id, last_feedback: task.last_feedback, finished_at: core.now() };
      } else {
        task.implementation_commit = null;
      }
      const evidence = { status: task.status, feedback: task.last_feedback, sat_version: task.sat.version,
        sat_result: result, finished_at: core.now() };
      if (record) Object.assign(record, evidence, { sat_pending: false, cause: result.status === "failed" ? "semantic" : null });
      else task.revalidations.push({ ...evidence, revision: task.revision });
    } catch (error) {
      const feedback = safeEvidence(phase + " infrastructure: " + error.message);
      task.last_feedback = feedback;
      task.status = "blocked";
      if (phase === "sat") {
        task.awaiting_sat = true;
        task.sat.status = "infrastructure_error";
        task.sat.last_result = null;
      } else if (phase === "implementation") {
        try { task.last_tree = core.snapshot(task); }
        catch {
          task.workspace = null;
          task.workspace_base = null;
          task.last_tree = null;
        }
        task.implementation_commit = null;
      }
      if (record) {
        (record.incidents ??= []).push({ phase, feedback, sat_version: task.sat.version, at: core.now() });
        Object.assign(record, { status: "failed", cause: phase + "_infrastructure", feedback, finished_at: core.now() });
      }
      this.paused.set(id, feedback);
    } finally {
      this.save();
    }
  }
}

module.exports = Summoner;
