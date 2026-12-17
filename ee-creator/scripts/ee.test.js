const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const { parseArguments, run } = require("./main");
const { git, loadCS } = require("./core/core");

function fixture(t, { name = "project", edges = [], mode = "monothread", budget = 2, memoryDirectory } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "haku-test-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const route = path.join(root, name);
  fs.mkdirSync(route);
  git(route, "init", "-q");
  git(route, "commit", "--allow-empty", "-qm", "Base");
  const ids = ["architecture", ...new Set(edges.flat().filter((id) => id !== "architecture"))];
  const nodes = ids.map((id) => {
    const type = id === "architecture" ? "architecture" : "module";
    const folder = type === "architecture" ? id : "modules/" + id;
    fs.mkdirSync(path.join(route, folder), { recursive: true });
    const stem = folder + "/" + id;
    fs.writeFileSync(path.join(route, stem + ".md"), "# " + id + "\n");
    fs.writeFileSync(path.join(route, stem + ".tex"), "% REQ-" + id + "\n");
    return { id, type, md: stem + ".md", tex: stem + ".tex" };
  });
  const graph = { schemaVersion: "1.0", nodes, edges: edges.map(([source, target]) => ({ source, target })) };
  fs.writeFileSync(path.join(route, "graph.json"), JSON.stringify(graph));
  const options = { memoryDirectory: memoryDirectory ?? path.join(root, "memories"),
    config: { general_configurations: { threads: { mode, max_tries: budget, max_concurrency: 2, model: "mock-model" } } } };
  const calls = [];
  let implement = async (task) => writeImplementation(task);
  options.adapter = {
    async implement(prompt, config) {
      const task = JSON.parse(prompt.split("\n").at(-1));
      calls.push({ task, config });
      await implement(task, config);
      return { status: "implemented", reasoning_summary: "Created candidate behavior.",
        feedback: "Ready to verify.", session: config.session ?? "session-" + task.module_id };
    }
  };
  return { root, route, options, calls, graph,
    useAgent: (agent) => { implement = agent; },
    execute: () => run(["-execute", route], options),
    memory: (limit) => run(["-getmemory", route, ...(limit ? ["--", limit.toString()] : [])], options),
    writeSAT(id, version = 1, predicate) {
      const component = loadCS(route).modules.get(id);
      const file = path.join(route, path.dirname(component.tex), "sat.v" + version + ".js");
      const required = edges.filter(([source]) => source === id).map(([, target]) => target);
      const condition = predicate ?? JSON.stringify([id, ...required]) + '.every(id => read(id) === "ok")';
      fs.writeFileSync(file, "// haku-sat: " + JSON.stringify({ context_signature: component.context,
        reason: "Reviewed requirement properties" }) + "\n" +
        "const {readFileSync} = require('node:fs');\n" +
        "function read(id) { try { return readFileSync(id + '.impl', 'utf8'); } catch { return ''; } }\n" +
        "const passed = " + condition + ";\n" +
        "const status = passed ? 'passed' : 'failed';\n" +
        "const results = [{ requirement_id: 'REQ-' + process.env.HAKU_MODULE_ID, property: 'Candidate satisfies contract', status, feedback: 'Candidate mismatch' }];\n" +
        "console.log(JSON.stringify({ module_id: process.env.HAKU_MODULE_ID, sat_version: Number(process.env.HAKU_SAT_VERSION)," +
        "status, summary:{total:1,passed:Number(passed),failed:Number(!passed)}, results }));\n", { flag: "wx" });
      return file;
    } };
}

function writeImplementation(task, value = "ok") {
  fs.writeFileSync(path.join(task.workspace, task.module_id + ".impl"), value);
}

test("parses both Haku commands and rejects invalid limits", () => {
  assert.deepEqual(parseArguments(["-execute", "/h"]), { command: "-execute", route: "/h", limit: undefined });
  assert.equal(parseArguments(["-getmemory", "/h", "--", "5"]).limit, 5);
  assert.equal(parseArguments(["-getmemory", "/h"]).limit, undefined);
  for (const value of ["0", "-2", "1.5", "NaN", "9999999999999999999", ""]) {
    assert.throws(() => parseArguments(["-getmemory", "/h", "--", value]), /Usage/);
  }
  assert.throws(() => parseArguments(["-execute", "/h", "--", "5"]), /Usage/);
});

test("hands off SAT before attempts, persists memory, and resumes mono sessions", async (t) => {
  const f = fixture(t, { edges: [["wallet", "architecture"]] });
  await assert.rejects(f.memory(), /No execution memory/);
  assert.equal(fs.existsSync(f.options.memoryDirectory), false);
  const blocked = await f.execute();
  assert.equal(blocked.status, "blocked");
  assert.equal(blocked.sat_handoffs.length, 2);
  assert.equal(f.calls.length, 0);
  for (const id of ["architecture", "wallet"]) f.writeSAT(id);
  f.useAgent(async (task) => {
    const memory = await f.memory();
    assert.equal(memory.tasks[task.module_id].attempts_used, 1);
    assert.equal(memory.tasks[task.module_id].history[0].status, "running");
    writeImplementation(task);
  });
  const completed = await f.execute();
  assert.equal(completed.status, "completed", JSON.stringify(completed.tasks));
  const memory = await f.memory();
  assert.equal(memory.tasks.architecture.thread_id, memory.tasks.wallet.thread_id);
  assert.equal(f.calls[1].config.session, "session-architecture");
  assert.equal(memory.records[0].module_id, "wallet");
  assert.equal(memory.records[0].sat_result.status, "passed");
  assert.equal(Object.keys(memory).includes("signatures"), true);
  assert.equal((await f.memory(1)).records.length, 1);
  const file = path.join(f.options.memoryDirectory, "project.json");
  const bytes = fs.readFileSync(file);
  assert.deepEqual(Object.keys(JSON.parse(bytes)).slice(0, 2), ["harness_route", "signatures"]);
  await f.memory(1);
  assert.deepEqual(fs.readFileSync(file), bytes);
  assert.equal((await f.execute()).ok, true);
  assert.equal(f.calls.length, 2);
  assert.equal(git(f.route, "status", "--porcelain").includes(".impl"), false);
});

test("exhausts retries, blocks dependents, and resumes after a corrected candidate passes", async (t) => {
  const f = fixture(t, { edges: [["session", "architecture"], ["wallet", "session"], ["reports", "architecture"]] });
  for (const id of ["architecture", "session", "wallet", "reports"]) f.writeSAT(id);
  f.useAgent(async (task) => writeImplementation(task, task.module_id === "session" ? "wrong" : "ok"));
  const failed = await f.execute();
  assert.equal(failed.ok, false);
  assert.equal(failed.status, "partial");
  assert.equal(failed.tasks.reports.status, "completed");
  assert.deepEqual(failed.tasks.wallet.blocked_by, ["session"]);
  assert.equal(failed.last_executed_module.module_id, "session");
  assert.equal(failed.last_successfully_completed_module.module_id, "reports");
  const memory = await f.memory();
  assert.equal(memory.tasks.wallet.attempts_used, 0);
  assert.equal(memory.tasks.session.attempts_used, 2);
  assert.equal(memory.tasks.session.attempts_remaining, 0);
  assert.equal(memory.tasks.session.sat.last_result.status, "failed");
  assert.equal(memory.tasks.session.history[1].sat_version, 1);
  assert.equal(memory.tasks.session.sat_reviews.length, 1);
  assert.equal((await f.execute()).ok, false);
  assert.equal(f.calls.length, 4);
  fs.writeFileSync(path.join(memory.tasks.session.workspace, "session.impl"), "ok");
  assert.equal((await f.execute()).status, "completed");
  const recovered = await f.memory();
  assert.equal(recovered.tasks.session.attempts_used, 2);
  assert.equal(recovered.tasks.session.revalidations[0].sat_result.status, "passed");
  assert.equal(recovered.tasks.wallet.attempts_used, 1);
});

test("changes specifications and SAT versions while reusing unaffected completed modules", async (t) => {
  const f = fixture(t, { edges: [["session", "architecture"], ["wallet", "session"], ["reports", "architecture"]] });
  for (const id of ["architecture", "session", "wallet", "reports"]) f.writeSAT(id);
  assert.equal((await f.execute()).ok, true);
  const initial = await f.memory();
  const oldSAT = path.join(f.route, "modules/session/sat.v1.js");
  const oldBytes = fs.readFileSync(oldSAT);
  fs.appendFileSync(path.join(f.route, "modules/session/session.tex"), "% Updated approved property\n");
  const pending = await f.execute();
  assert.deepEqual(pending.sat_handoffs.map((entry) => entry.module_id), ["session", "wallet"]);
  assert.equal(pending.sat_handoffs[0].version, 2);
  f.writeSAT("session", 2);
  f.writeSAT("wallet", 2);
  assert.equal((await f.execute()).ok, true);
  const revised = await f.memory();
  assert.deepEqual(fs.readFileSync(oldSAT), oldBytes);
  assert.notEqual(initial.signatures.harness, revised.signatures.harness);
  assert.equal(revised.tasks.session.sat.version, 2);
  assert.equal(revised.tasks.session.attempts_used, 1);
  assert.deepEqual(revised.tasks.session.history.map((entry) => entry.revision), [1, 2]);
  assert.equal(revised.tasks.reports.implementation_commit, initial.tasks.reports.implementation_commit);
  assert.equal(f.calls.length, 6);
  fs.appendFileSync(path.join(f.route, "modules/session/sat.v2.js"), "// tampered\n");
  const tampered = await f.execute();
  assert.equal(tampered.tasks.session.status, "blocked");
  assert.match(tampered.sat_handoffs[0].reason, /changed or disappeared/);
});

test("uses distinct worktrees, proceeds without a global wave barrier, and excludes another writer", async (t) => {
  const f = fixture(t, { mode: "multithread", edges: [["a", "architecture"], ["b", "architecture"], ["c", "a"]] });
  for (const id of ["architecture", "a", "b", "c"]) f.writeSAT(id);
  let release;
  const held = new Promise((resolve) => { release = resolve; });
  let started;
  const start = new Promise((resolve) => { started = resolve; });
  let advanced;
  const advance = new Promise((resolve) => { advanced = resolve; });
  f.useAgent(async (task) => {
    if (task.module_id === "b") {
      started();
      await held;
    }
    if (task.module_id === "c") advanced();
    writeImplementation(task);
  });
  const executing = f.execute();
  try {
    await Promise.race([start, executing.then((result) => {
      throw new Error("Concurrent branch did not start: " + JSON.stringify(result.tasks));
    })]);
    await assert.rejects(f.execute(), /Another Haku execution/);
    await Promise.race([advance, new Promise((_, reject) => {
      const timer = setTimeout(() => reject(new Error("dependent did not advance")), 5000);
      timer.unref();
    })]);
    const memory = await f.memory();
    assert.equal(memory.tasks.b.status, "running");
    assert.equal(memory.tasks.a.status, "completed");
    assert.notEqual(memory.tasks.a.workspace, memory.tasks.b.workspace);
    assert.notEqual(memory.tasks.a.thread_id, memory.tasks.b.thread_id);
  } finally {
    release();
    assert.equal((await executing).ok, true);
  }
});

test("separates same-name memories and recovers an interrupted reservation", async (t) => {
  const a = fixture(t);
  const b = fixture(t, { memoryDirectory: a.options.memoryDirectory });
  await Promise.all([a.execute(), b.execute()]);
  const identities = fs.readdirSync(a.options.memoryDirectory).filter((name) => name.endsWith(".json"));
  assert.equal(identities.length, 2);
  assert.ok(identities.some((name) => /^project--[0-9a-f]{64}\.json$/.test(name)));
  assert.equal((await a.memory()).harness_route, a.route);
  assert.equal((await b.memory()).harness_route, b.route);
  a.writeSAT("architecture");
  const file = path.join(a.options.memoryDirectory, identities.find((name) =>
    JSON.parse(fs.readFileSync(path.join(a.options.memoryDirectory, name))).harness_route === a.route));
  const memory = JSON.parse(fs.readFileSync(file, "utf8"));
  Object.assign(memory.tasks.architecture, { status: "running", attempts_used: 1, attempts_remaining: 1 });
  memory.sequence = 1;
  memory.tasks.architecture.history.push({ attempt: 1, sequence: 1, status: "running", revision: 1 });
  fs.writeFileSync(file, JSON.stringify(memory));
  assert.equal((await a.execute()).ok, true);
  const recovered = await a.memory();
  assert.equal(recovered.tasks.architecture.history[0].cause, "interrupted");
  assert.equal(recovered.tasks.architecture.attempts_used, 2);
});

test("malformed SAT evidence blocks as infrastructure and re-verifies without spending another attempt", async (t) => {
  const f = fixture(t);
  f.writeSAT("architecture", 1, "JSON.parse('invalid')");
  const blocked = await f.execute();
  assert.equal(blocked.status, "blocked");
  const memory = await f.memory();
  assert.equal(memory.tasks.architecture.sat.status, "infrastructure_error");
  assert.equal(memory.tasks.architecture.history[0].cause, "sat_infrastructure");
  f.writeSAT("architecture", 2);
  assert.equal((await f.execute()).ok, true);
  const updated = await f.memory();
  assert.equal(updated.tasks.architecture.attempts_used, 1);
  assert.equal(updated.tasks.architecture.history[0].incidents.length, 1);
});

test("rejects a cyclic graph before creating memory and invalidates changed graph dependencies", async (t) => {
  const f = fixture(t, { edges: [["wallet", "architecture"], ["reports", "architecture"]] });
  f.graph.edges.push({ source: "architecture", target: "wallet" });
  const graphFile = path.join(f.route, "graph.json");
  fs.writeFileSync(graphFile, JSON.stringify(f.graph));
  await assert.rejects(f.execute(), /Cyclic CS/);
  assert.equal(fs.existsSync(f.options.memoryDirectory), false);
  f.graph.edges.pop();
  fs.writeFileSync(graphFile, JSON.stringify(f.graph));
  for (const id of ["architecture", "wallet", "reports"]) f.writeSAT(id);
  assert.equal((await f.execute()).ok, true);
  const earlier = await f.memory();
  f.graph.edges.push({ source: "wallet", target: "reports" });
  fs.writeFileSync(graphFile, JSON.stringify(f.graph));
  const pending = await f.execute();
  assert.deepEqual(pending.sat_handoffs.map(({ module_id }) => module_id), ["wallet"]);
  const changed = await f.memory();
  assert.notEqual(earlier.signatures.graph, changed.signatures.graph);
  assert.equal(changed.tasks.wallet.attempts_used, 0);
  assert.equal(changed.tasks.reports.implementation_commit, earlier.tasks.reports.implementation_commit);
});

test("rejects candidate edits to protected CS paths before accepting a module", async (t) => {
  const f = fixture(t);
  f.writeSAT("architecture");
  f.useAgent(async (task) => {
    writeImplementation(task);
    fs.mkdirSync(path.join(task.workspace, "architecture"));
    fs.writeFileSync(path.join(task.workspace, "architecture", "architecture.tex"), "% unauthorized");
  });
  const result = await f.execute();
  assert.equal(result.tasks.architecture.status, "blocked");
  assert.match(result.tasks.architecture.feedback, /protected CS artifact/);
  assert.equal(result.tasks.architecture.implementation_commit, null);
  assert.match(fs.readFileSync(path.join(f.route, "architecture", "architecture.tex"), "utf8"), /REQ-architecture/);
});

function publishPending(f, ...changes) {
  const cs = loadCS(f.route);
  const file = path.join(cs.root, "pending_changes.json");
  fs.writeFileSync(file, JSON.stringify({
    schemaVersion: "1.0",
    changes: changes.map(({ module, id = "change-" + module, ...rest }) => {
      const node = cs.modules.get(module);
      return {
        id, module, publicationId: "publish-test", caseId: "ERR-001", status: "pending",
        requirements: { added: [], modified: ["REQ-" + module], removed: [] },
        schemas: { added: [], modified: ["UpdatedSchema"], removed: [] },
        description: "Implement the revised requirement.", specifications: { md: node.md, tex: node.tex }, ...rest
      };
    })
  }));
  return file;
}

test("--execute_pending sends absolute paths, resumes from accepted code and records completion once", async (t) => {
  const f = fixture(t, { edges: [["wallet", "architecture"], ["reports", "architecture"]] });
  for (const id of ["architecture", "wallet", "reports"]) f.writeSAT(id);
  f.useAgent(async (task) => {
    writeImplementation(task);
    if (task.module_id === "wallet") fs.writeFileSync(path.join(task.workspace, "wallet-existing.js"), "previous");
  });
  assert.equal((await f.execute()).status, "completed");
  const previous = (await f.memory()).tasks.wallet.implementation_commit;
  f.calls.length = 0;

  fs.appendFileSync(path.join(f.route, "modules/wallet/wallet.tex"), "% revised\n");
  const queue = publishPending(f,
    { module: "wallet", implementationFiles: ["src/new-wallet.js"] },
    { module: "wallet", id: "change-wallet-also" },
    { module: "reports", status: "implemented" });
  const original = fs.readFileSync(queue);
  const executePending = () => run(["--execute_pending", f.route], f.options);
  const blocked = await executePending();
  assert.deepEqual(blocked.sat_handoffs.map((handoff) => handoff.module_id), ["wallet"]);
  assert.deepEqual(Object.keys(blocked.tasks).sort(), ["architecture", "wallet"]);
  assert.equal(f.calls.length, 0);
  assert.deepEqual(blocked.changes.map(({ status }) => status), ["pending", "pending"]);

  f.writeSAT("wallet", 2);
  f.useAgent(async (task) => {
    assert.equal(fs.readFileSync(path.join(task.workspace, "wallet-existing.js"), "utf8"), "previous");
    fs.writeFileSync(path.join(task.workspace, "wallet-existing.js"), "updated");
  });
  const accepted = await executePending();
  assert.equal(accepted.status, "completed");
  assert.deepEqual(f.calls.map(({ task }) => task.module_id), ["wallet"]);
  const task = f.calls[0].task;
  assert.deepEqual(task.pending.specification_files, [
    path.join(f.route, "modules/wallet/wallet.md"), path.join(f.route, "modules/wallet/wallet.tex")
  ]);
  assert.deepEqual(task.pending.implementation_files, ["src/new-wallet.js", "wallet-existing.js", "wallet.impl"]
    .map((file) => path.join(task.workspace, file)));
  assert.deepEqual(task.pending.changes.map(({ id }) => id), ["change-wallet", "change-wallet-also"]);
  assert.deepEqual(accepted.changes.map(({ status }) => status), ["implemented", "implemented"]);
  assert.deepEqual(fs.readFileSync(queue), original);
  const memory = await f.memory();
  assert.equal(memory.tasks.wallet.previous_implementation_commit, previous);
  assert.equal(memory.completed_pending_changes["change-wallet"].implementation_commit,
    memory.tasks.wallet.implementation_commit);
  assert.equal((await executePending()).status, "no_pending_changes");
  assert.equal(f.calls.length, 1);
});

test("--execute_pending schedules only required prerequisites and discovers matching tracked paths", async (t) => {
  const f = fixture(t, { edges: [["wallet", "architecture"], ["reports", "architecture"]] });
  fs.mkdirSync(path.join(f.route, "src/wallet"), { recursive: true });
  fs.writeFileSync(path.join(f.route, "src/wallet/repository.js"), "existing");
  git(f.route, "add", "src/wallet/repository.js");
  git(f.route, "commit", "-qm", "Track wallet repository");
  for (const id of ["architecture", "wallet"]) f.writeSAT(id);
  publishPending(f, { module: "wallet" });
  const result = await run(["--execute_pending", f.route], f.options);
  assert.equal(result.status, "completed");
  assert.deepEqual(f.calls.map(({ task }) => task.module_id), ["architecture", "wallet"]);
  const wallet = f.calls[1].task;
  assert.deepEqual(wallet.pending.implementation_files, [path.join(wallet.workspace, "src/wallet/repository.js")]);
  assert.deepEqual(Object.keys(result.tasks), ["architecture", "wallet"]);
});

test("--execute_pending requires a fresh SAT for requirement-only changes and retains failed entries", async (t) => {
  const f = fixture(t, { edges: [["wallet", "architecture"]], budget: 1 });
  for (const id of ["architecture", "wallet"]) f.writeSAT(id);
  assert.equal((await f.execute()).ok, true);
  const file = publishPending(f, { module: "wallet" });
  const before = fs.readFileSync(file);
  const executePending = () => run(["--execute_pending", f.route], f.options);
  const blocked = await executePending();
  assert.equal(blocked.sat_handoffs[0].module_id, "wallet");
  assert.equal(blocked.sat_handoffs[0].version, 2);
  f.writeSAT("wallet", 2, 'read("wallet") === "revised"');
  const failed = await executePending();
  assert.equal(failed.ok, false);
  assert.equal(failed.changes[0].status, "pending");
  assert.equal(failed.tasks.wallet.attempts_remaining, 0);
  assert.deepEqual(fs.readFileSync(file), before);
  assert.equal((await executePending()).changes[0].status, "pending");
  assert.equal(f.calls.length, 3);
});

test("--execute_pending rejects invalid records and routes", async (t) => {
  const f = fixture(t, { edges: [["wallet", "architecture"]] });
  assert.equal(parseArguments(["--execute_pending", f.route]).command, "--execute_pending");
  assert.throws(() => parseArguments(["--execute_pending", f.route, "--", "1"]), /Usage/);
  const executePending = () => run(["--execute_pending", f.route], f.options);
  await assert.rejects(executePending(), /No pending_changes.json/);
  publishPending(f, { module: "wallet", specifications: { md: "modules/reports/reports.md", tex: "modules/wallet/wallet.tex" } });
  await assert.rejects(executePending(), /does not match a CS component/);
  publishPending(f, { module: "wallet", implementationFiles: ["../outside.js"] });
  await assert.rejects(executePending(), /Invalid repository-relative implementationFiles/);
  publishPending(f, { module: "wallet" }, { module: "wallet" });
  await assert.rejects(executePending(), /duplicate pending change ID/);
  assert.equal(fs.existsSync(f.options.memoryDirectory), false);
});
