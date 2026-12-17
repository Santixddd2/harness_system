const fs = require("node:fs");
const path = require("node:path");
const { createHash, randomUUID } = require("node:crypto");
const { execFileSync, spawnSync } = require("node:child_process");

const sha256 = (value) => createHash("sha256").update(value).digest("hex");
const signature = (value) => sha256(JSON.stringify(value));
const readJson = (file) => JSON.parse(fs.readFileSync(file, "utf8"));
const now = () => new Date().toISOString();

function directory(route) {
  const resolved = fs.realpathSync(route);
  if (!fs.statSync(resolved).isDirectory()) throw new Error("Expected a directory: " + resolved);
  return resolved;
}

function localFile(root, name) {
  if (typeof name !== "string" || !name || path.isAbsolute(name) || name.split(/[\\/]/).includes("..")) {
    throw new Error("Invalid CS-relative path: " + name);
  }
  const file = path.join(root, name);
  const resolved = fs.realpathSync(file);
  if (resolved !== file || !fs.lstatSync(file).isFile()) throw new Error("Expected a regular CS file: " + name);
  return file;
}

function loadCS(route) {
  const candidates = [route, ...fs.readdirSync(route, { withFileTypes: true })
    .filter((entry) => entry.isDirectory()).map((entry) => path.join(route, entry.name))]
    .filter((candidate) => fs.existsSync(path.join(candidate, "graph.json")));
  if (candidates.length !== 1) throw new Error("Expected one CS graph at the Harness root or in a direct child");
  const root = candidates[0];
  const graphBytes = fs.readFileSync(localFile(root, "graph.json"));
  const graph = JSON.parse(graphBytes);
  if (graph.schemaVersion !== "1.0" || !Array.isArray(graph.nodes) || !Array.isArray(graph.edges)) {
    throw new Error("Unsupported CS graph contract");
  }
  if (["cycles", "architecturalViolations", "unresolvedReferences", "ambiguousReferences"]
    .some((key) => graph[key]?.length)) throw new Error("CS graph contains cycles or unresolved validation findings");
  const modules = new Map();
  let architecture;
  for (const node of graph.nodes) {
    const { id, type, md, tex } = node;
    if (typeof id !== "string" || !/^[A-Za-z][A-Za-z0-9_-]*$/.test(id) || modules.has(id) ||
      !["module", "architecture"].includes(type)) throw new Error("Invalid or duplicate CS component: " + id);
    if (type === "architecture" && (architecture || id !== "architecture")) throw new Error("Invalid CS architecture node");
    const base = type === "architecture" ? "architecture/architecture" : "modules/" + id + "/" + id;
    if (md !== base + ".md" || tex !== base + ".tex") throw new Error("Invalid specification pair for " + id);
    const mdBytes = fs.readFileSync(localFile(root, md));
    const texBytes = fs.readFileSync(localFile(root, tex));
    const decoder = new TextDecoder("utf-8", { fatal: true });
    const component = { id, md, tex, markdown: decoder.decode(mdBytes), z: decoder.decode(texBytes),
      own: signature([md, sha256(mdBytes), tex, sha256(texBytes)]), dependencies: new Set() };
    modules.set(id, component);
    if (type === "architecture") architecture = component;
  }
  if (!architecture) throw new Error("CS graph needs one architecture node");
  for (const { source, target } of graph.edges) {
    if (!modules.has(source) || !modules.has(target)) throw new Error("Unknown endpoint in CS graph");
    modules.get(source).dependencies.add(target);
  }
  const order = [];
  const pending = new Set(modules.keys());
  while (pending.size) {
    const ready = [...pending].filter((id) => [...modules.get(id).dependencies].every((dep) => !pending.has(dep))).sort();
    if (!ready.length) throw new Error("Cyclic CS dependencies are unsupported");
    for (const id of ready) {
      const component = modules.get(id);
      component.dependencies = [...component.dependencies].sort();
      const ancestors = new Set(component.dependencies.flatMap((dep) => [dep, ...modules.get(dep).ancestors]));
      component.ancestors = order.filter((dep) => ancestors.has(dep));
      component.context = signature([component.own, architecture.own,
        component.dependencies.map((dep) => [dep, modules.get(dep).context])]);
      pending.delete(id);
      order.push(id);
    }
  }
  const graphSignature = sha256(graphBytes);
  return { root, modules, architecture, order, graphSignature, harnessSignature: signature([
    graphSignature, [...modules.keys()].sort().map((id) => [id, modules.get(id).own])
  ]) };
}

function implementationPath(file) {
  return typeof file === "string" && file.length > 0 && !/[\x00-\x1f\\]/.test(file) &&
    !file.split("/").some((part) => ["", ".", "..", ".git"].includes(part));
}

function publishedGroups(groups) {
  return groups && ["added", "modified", "removed"].every((kind) =>
    Array.isArray(groups[kind]) && groups[kind].every((id) => typeof id === "string" && Boolean(id.trim())));
}

function readPendingChanges(cs) {
  if (fs.existsSync(path.join(cs.root, ".cs-publish.lock"))) {
    throw new Error("The CS is being published. Retry after publication finishes.");
  }
  if (!fs.existsSync(path.join(cs.root, "pending_changes.json"))) {
    throw new Error("No pending_changes.json in " + cs.root + ". Run HakuCs --publish first.");
  }
  const file = localFile(cs.root, "pending_changes.json");
  const queue = readJson(file);
  if (queue?.schemaVersion !== "1.0" || !Array.isArray(queue.changes)) {
    throw new Error("Invalid pending_changes.json contract");
  }
  const groups = new Map();
  const ids = new Set();
  for (const entry of queue.changes) {
    if (typeof entry?.id !== "string" || !entry.id.trim() || ids.has(entry.id) ||
        typeof entry.status !== "string" || !entry.status.trim()) {
      throw new Error("Invalid or duplicate pending change ID");
    }
    ids.add(entry.id);
    if (entry.status !== "pending") continue;
    if (![entry.publicationId, entry.caseId, entry.description].every((value) => typeof value === "string" && value.trim()) ||
        !publishedGroups(entry.requirements) || !publishedGroups(entry.schemas)) {
      throw new Error("Invalid published change details for " + entry.id);
    }
    const component = cs.modules.get(entry.module);
    if (!component || entry.specifications?.md !== component.md || entry.specifications?.tex !== component.tex) {
      throw new Error("Pending change " + entry.id + " does not match a CS component and its specification paths");
    }
    const implementationFiles = entry.implementationFiles ?? [];
    if (!Array.isArray(implementationFiles) || !implementationFiles.every(implementationPath)) {
      throw new Error("Invalid repository-relative implementationFiles for pending change " + entry.id);
    }
    if (!groups.has(component.id)) groups.set(component.id, []);
    groups.get(component.id).push({
      id: entry.id, publicationId: entry.publicationId, caseId: entry.caseId, description: entry.description,
      requirements: entry.requirements, schemas: entry.schemas, implementationFiles,
      specifications: [localFile(cs.root, component.md), localFile(cs.root, component.tex)]
    });
  }
  return { file, groups };
}

function withLock(file, action, { blocking = false, directoryLock = false } = {}) {
  const fd = fs.openSync(file, directoryLock ? "r" : "a", 0o600);
  const unlock = () => fs.closeSync(fd);
  let result;
  try {
    const lock = spawnSync("flock", [...(blocking ? [] : ["-n"]), "-E", "75", "3"], { stdio: ["ignore", "ignore", "ignore", fd] });
    if (lock.error) throw lock.error;
    if (lock.status === 75) throw new Error("Another Haku execution owns this Harness memory");
    if (lock.status !== 0) throw new Error("Unable to acquire execution memory lock");
    result = action();
  } catch (error) {
    unlock();
    throw error;
  }
  if (result?.then) return result.finally(unlock);
  unlock();
  return result;
}

function memoryFile(folder, route) {
  const name = (path.basename(route) || "harness").replace(/[^A-Za-z0-9_.-]/g, "_").slice(0, 100);
  const prefix = name + "--" + sha256(route);
  const existing = fs.existsSync(folder) ? fs.readdirSync(folder).filter((file) =>
    file === name + ".json" || file === prefix + ".json" || (file.startsWith(prefix + "-") && file.endsWith(".json"))) : [];
  for (const entry of existing.sort()) {
    const file = path.join(folder, entry);
    if (!fs.lstatSync(file).isFile()) throw new Error("Invalid memory file at " + file);
    if (readJson(file).harness_route === route) return file;
  }
  for (let index = 0; ; index++) {
    const basename = index === 0 ? name : prefix + (index === 1 ? "" : "-" + index);
    const file = path.join(folder, basename + ".json");
    if (!fs.existsSync(file)) return file;
  }
}

function writeMemory(file, memory) {
  const temporary = file + "." + randomUUID() + ".tmp";
  try {
    const fd = fs.openSync(temporary, "wx", 0o600);
    try {
      fs.writeFileSync(fd, JSON.stringify(memory, null, 2) + "\n");
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    fs.renameSync(temporary, file);
    const folder = fs.openSync(path.dirname(file), "r");
    try { fs.fsyncSync(folder); } finally { fs.closeSync(folder); }
  } finally {
    fs.rmSync(temporary, { force: true });
  }
}

function git(cwd, ...args) {
  const env = { ...process.env };
  for (const name of ["GIT_DIR", "GIT_WORK_TREE", "GIT_INDEX_FILE", "GIT_COMMON_DIR", "GIT_OBJECT_DIRECTORY",
    "GIT_ALTERNATE_OBJECT_DIRECTORIES", "GIT_NAMESPACE", "GIT_PREFIX"]) delete env[name];
  try {
    const output = execFileSync("git", ["-C", cwd, "-c", "core.hooksPath=/dev/null", "-c", "commit.gpgSign=false",
      "-c", "user.name=Haku", "-c", "user.email=haku@localhost", ...args],
      { env, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], timeout: 30000 });
    return output.includes("\0") ? output : output.trim();
  } catch (error) {
    throw new Error("Git " + args[0] + " failed: " + (error.stderr?.trim() || error.message));
  }
}

function repositoryFor(route, configured) {
  const candidate = configured ? directory(path.resolve(route, configured)) : route;
  return directory(git(candidate, "rev-parse", "--show-toplevel"));
}

function workspaceFor(memory, component, task, seed) {
  const repo = memory.repository;
  const common = git(repo, "rev-parse", "--path-format=absolute", "--git-common-dir");
  const folder = path.join(common, "haku-worktrees", memory.execution_id);
  const prefix = component.id + "-r" + task.revision + "-";
  if (task.workspace) {
    const workspace = task.workspace;
    if (path.dirname(workspace) !== folder || !path.basename(workspace).startsWith(prefix) ||
      git(workspace, "rev-parse", "--show-toplevel") !== workspace) {
      throw new Error("Recorded worktree no longer matches the assigned workspace");
    }
    return workspace;
  }
  const workspace = path.join(folder, prefix + randomUUID());
  fs.mkdirSync(folder, { recursive: true });
  git(repo, "worktree", "add", "--detach", workspace, memory.base_commit);
  try {
    for (const id of component.ancestors) {
      const commit = memory.tasks[id].implementation_commit;
      if (!commit) throw new Error("Missing accepted implementation of " + id);
      if (git(workspace, "diff-tree", "--no-commit-id", "--name-only", "-r", commit)) {
        git(workspace, "cherry-pick", "--keep-redundant-commits", commit);
      }
    }
    if (seed && git(workspace, "diff-tree", "--no-commit-id", "--name-only", "-r", seed)) {
      git(workspace, "cherry-pick", "--no-commit", seed);
    }
  } catch (error) {
    git(repo, "worktree", "remove", "--force", workspace);
    throw error;
  }
  task.workspace = workspace;
  task.workspace_base = git(workspace, "rev-parse", "HEAD");
  return workspace;
}

function pendingContext(cs, memory, component, task, changes) {
  const seed = task.previous_implementation_commit;
  const previous = seed ?
    git(task.workspace, "diff-tree", "--no-commit-id", "--name-only", "--no-renames", "-r", "-z", seed)
      .split("\0").filter(Boolean) : [];
  const paths = new Set([...previous.filter(implementationPath), ...changes.flatMap((change) => change.implementationFiles)]);
  const protectedCS = protectedPaths(cs, memory);
  if (!paths.size) {
    const moduleName = component.id.toLowerCase();
    for (const file of git(task.workspace, "ls-files", "-z").split("\0").filter(implementationPath)) {
      const parts = file.toLowerCase().split("/");
      if (parts.at(-1).split(".")[0] === moduleName || parts.slice(0, -1).includes(moduleName)) {
        if (!isProtected(protectedCS, file)) paths.add(file);
      }
    }
  }
  const implementationFiles = [];
  for (const file of [...paths].sort()) {
    if (isProtected(protectedCS, file)) throw new Error("Pending change targets a protected CS artifact: " + file);
    const resolved = path.join(task.workspace, file);
    // A proposed new file may be absent, but its existing parents must stay in the worktree.
    for (let current = resolved; current !== task.workspace; current = path.dirname(current)) {
      if (fs.lstatSync(current, { throwIfNoEntry: false })?.isSymbolicLink()) {
        throw new Error("Pending implementation path traverses a symbolic link: " + file);
      }
    }
    implementationFiles.push(resolved);
  }
  const traceability = "modules/traceability.json";
  return { changes, specification_files: changes[0].specifications, implementation_files: implementationFiles,
    ...(fs.existsSync(path.join(cs.root, traceability)) && { traceability_file: localFile(cs.root, traceability) }) };
}

function snapshot(task) {
  if (git(task.workspace, "rev-parse", "HEAD") !== task.workspace_base) {
    throw new Error("Workspace HEAD changed outside Summoner");
  }
  git(task.workspace, "add", "-A");
  return git(task.workspace, "write-tree");
}

function protectedPaths(cs, memory) {
  const relative = path.relative(memory.repository, cs.root);
  if (path.isAbsolute(relative) || relative === ".." || relative.startsWith(".." + path.sep)) return new Set();
  const files = new Set(["graph.json", "compilation.tex", "feedback.md", "pending_changes.json", "modules/traceability.json"]);
  for (const component of cs.modules.values()) {
    files.add(component.md);
    files.add(component.tex);
  }
  return new Set([...files].map((file) => path.join(relative, file)));
}

function isProtected(files, file) {
  if (files.has(file)) return true;
  return /^sat\.v\d+\.js$/.test(path.basename(file)) &&
    [".tex", ".md"].some((ext) => files.has(path.join(path.dirname(file), path.basename(path.dirname(file)) + ext)));
}

function assertProtected(cs, memory, task) {
  const relative = path.relative(memory.repository, cs.root);
  const files = protectedPaths(cs, memory);
  if (!files.size) return;
  for (const file of git(task.workspace, "diff", "--cached", "--no-renames", "--name-only", "-z").split("\0")) {
    if (isProtected(files, file)) {
      throw new Error("Candidate changes a protected CS artifact: " + path.relative(relative || ".", file));
    }
  }
}

function accept(memory, task, moduleId, tree) {
  const commit = git(task.workspace, "commit-tree", tree, "-p", task.workspace_base,
    "-m", "Accept " + moduleId + " revision " + task.revision);
  git(task.workspace, "update-ref", "refs/haku/" + memory.execution_id + "/" + moduleId + "/" + commit, commit);
  return commit;
}

module.exports = { sha256, readJson, now, directory, loadCS, readPendingChanges, withLock, memoryFile, writeMemory,
  git, repositoryFor, workspaceFor, pendingContext, snapshot, assertProtected, accept };
