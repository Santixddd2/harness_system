const fs = require("node:fs");
const path = require("node:path");
const { createHash } = require("node:crypto");
const { componentsAt, writeDerived } = require("./specification_sources");

const version = "1.0";
const observationId = /^ERR-[0-9]+$/;
const requirementId = /^[A-Za-z][A-Za-z0-9_-]*$/;
const stat = (file) => fs.lstatSync(file, { throwIfNoEntry: false });
const isObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const isText = (value) => typeof value === "string" && Boolean(value.trim());
const hash = (contents) => createHash("sha256").update(contents).digest("hex");

function readFile(file) {
  if (!stat(file)?.isFile()) throw new Error("Expected a regular file: " + file);
  return fs.readFileSync(file);
}

function readJson(file, contents = readFile(file)) {
  try {
    const data = JSON.parse(contents.toString("utf8"));
    if (isObject(data) && data.schemaVersion === version) return data;
  } catch {
    throw new Error("Invalid JSON: " + file);
  }
  throw new Error("Expected a JSON object with schemaVersion " + version + ": " + file);
}

function uniqueStrings(values) {
  return Array.isArray(values) && values.every(isText) && new Set(values).size === values.length;
}

function readObservations(file) {
  const { observations } = readJson(file);
  if (!Array.isArray(observations) || !observations.length) {
    throw new Error("debugging.json must contain at least one observation.");
  }
  const ids = new Set();
  for (const value of observations) {
    if (!isObject(value) || typeof value.id !== "string" || !observationId.test(value.id) || ids.has(value.id) ||
        !isText(value.observed) || !(value.expected === null || isText(value.expected)) ||
        !uniqueStrings(value.moduleIds) || !uniqueStrings(value.ambiguities)) {
      throw new Error("Invalid or duplicate debug observation: " + (value?.id ?? "(missing id)"));
    }
    if ((!value.moduleIds.length || value.expected === null) && !value.ambiguities.length) {
      throw new Error(value.id + " must explain missing expected behavior or module localization in ambiguities.");
    }
    ids.add(value.id);
  }
  return observations;
}

function readRequirements(markdown) {
  // Read the three-column workspace template, preserving inline Markdown in statements.
  const rows = markdown.split(/\r?\n/).map((line) => {
    const row = line.trim();
    if (!(row.startsWith("|") && row.endsWith("|"))) return [];
    return row.slice(1, -1).split(/(?<!\\)\|/).map((cell) => cell.trim().replace(/\\\|/g, "|"));
  });
  const header = rows.findIndex((row) => row.join("|") === "ID|Origin|Statement");
  const separator = rows[header + 1];
  if (header < 0 || separator?.length !== 3 || !separator.every((cell) => /^:?-{3,}:?$/.test(cell))) {
    throw new Error("Debug requires the Requirements table with ID, Origin and Statement columns.");
  }
  const requirements = new Map();
  for (const row of rows.slice(header + 2)) {
    if (!row.length) break;
    const [id, origin, description] = row;
    if (row.length !== 3 || !requirementId.test(id) || !origin || !description || requirements.has(id)) {
      throw new Error("Invalid or duplicate requirement in the source workspace: " + (id || "(missing id)"));
    }
    requirements.set(id, { id, origin, description });
  }
  if (!requirements.size) throw new Error("The source Requirements table has no entries.");
  return requirements;
}

function readGraph(file, contents, root) {
  return indexGraph(readJson(file, contents), root);
}

function indexGraph({ nodes, edges }, root) {
  const components = new Map(componentsAt(root).map((component) => [component.id, component]));
  if (!Array.isArray(nodes) || nodes.length !== components.size || !Array.isArray(edges)) {
    throw new Error("Invalid graph.json nodes or edges.");
  }
  const index = new Map();
  for (const node of nodes) {
    const component = components.get(node?.id);
    if (!component || index.has(node.id) || ["type", "md", "tex"].some((key) => component[key] !== node[key]) ||
        !Array.isArray(node.symbols) || !node.symbols.every((symbol) =>
          isObject(symbol) && isText(symbol.name) && isText(symbol.kind))) {
      throw new Error("Invalid graph node or mismatched specification pair: " + (node?.id ?? "(missing id)"));
    }
    index.set(node.id, { ...component, schemas: new Set(node.symbols.filter(({ kind }) => kind === "schema")
      .map(({ name }) => name)), prerequisites: new Set(), dependents: new Set(), requirements: [] });
  }
  for (const edge of edges) {
    if (!index.has(edge?.source) || !index.has(edge?.target)) throw new Error("Unknown graph edge endpoint.");
    index.get(edge.source).prerequisites.add(edge.target);
    index.get(edge.target).dependents.add(edge.source);
  }
  return index;
}

function loadTraceability(file, contents, index, requirements) {
  validateTraceability(readJson(file, contents), index, requirements);
}

function validateTraceability({ modules }, index, requirements) {
  if (!Array.isArray(modules)) throw new Error("traceability.json must contain a modules array.");
  const mapped = new Set();
  for (const value of modules) {
    const node = index.get(value?.id);
    if (!node || mapped.has(node.id) || node.md !== value.md || node.tex !== value.tex ||
        !Array.isArray(value.requirements)) {
      throw new Error("Invalid traceability module or mismatched paths: " + (value?.id ?? "(missing id)"));
    }
    const linked = new Set();
    for (const link of value.requirements) {
      const requirement = requirements.get(link?.id);
      if (!requirement) throw new Error("Unknown requirement " + (link?.id ?? "(missing id)") + " in " + node.id);
      const schemas = link.schemas === undefined ? [] : link.schemas;
      if (linked.has(link.id) || !isText(link.justification) || !uniqueStrings(schemas) ||
          schemas.some((schema) => !node.schemas.has(schema)) || link.description !== requirement.description) {
        throw new Error("Invalid or stale traceability for " + link.id + " in " + node.id);
      }
      linked.add(link.id);
      node.requirements.push({ ...requirement, schemas, justification: link.justification });
    }
    mapped.add(node.id);
  }
  for (const node of index.values()) {
    if (node.type === "module" && !mapped.has(node.id)) throw new Error("Missing traceability for module " + node.id);
  }
}

function sourceFingerprint(graphBytes, traceabilityBytes, components, readSource) {
  const files = [...components].flatMap(({ md, tex }) => [md, tex]).sort();
  return hash(JSON.stringify([
    hash(graphBytes), hash(traceabilityBytes), ...files.map((file) => [file, hash(readSource(file))])
  ]));
}

function reachable(index, direct, direction) {
  const visited = new Set(direct);
  const queue = [...direct];
  for (let current = 0; current < queue.length; current++) {
    for (const neighbor of index.get(queue[current])[direction]) {
      if (visited.has(neighbor)) continue;
      visited.add(neighbor);
      queue.push(neighbor);
    }
  }
  return queue.slice(direct.length).sort();
}

function observationContext(observation, index, root) {
  const { id, observed, expected, ambiguities, moduleIds } = observation;
  for (const moduleId of moduleIds) {
    if (!index.has(moduleId)) throw new Error("Unknown module " + moduleId + " in " + id);
  }
  const component = (moduleId) => {
    const { type, tex, md, requirements } = index.get(moduleId);
    return { id: moduleId, type, tex: path.join(root, tex), md: path.join(root, md), requirements };
  };
  return {
    id, observed, expected, ambiguities,
    localization: moduleIds.length ? "located" : "unlocated",
    directModules: moduleIds.map(component),
    prerequisites: reachable(index, moduleIds, "prerequisites").map(component),
    dependents: reachable(index, moduleIds, "dependents").map(component)
  };
}

function isInside(parent, child) {
  const relative = path.relative(parent, child);
  return relative === "" || (!path.isAbsolute(relative) && relative.split(path.sep)[0] !== "..");
}

function rejectOverlap(directory, csRoot, requirementsFile) {
  for (const name of ["architecture", "modules"]) {
    if (isInside(path.join(csRoot, name), directory)) {
      throw new Error("The debug workspace cannot be inside the original CS source directories.");
    }
  }
  for (const name of ["baseline", "cases", "candidates"]) {
    const folder = path.join(directory, name);
    if (isInside(folder, csRoot) || isInside(folder, requirementsFile)) {
      throw new Error("Debug artifacts overlap the original workspace: " + folder);
    }
    const info = stat(folder);
    if (info && !info.isDirectory()) throw new Error("Expected a regular directory: " + folder);
  }
}

function checkCopies(directory, snapshots, immutable) {
  for (const { name, contents } of snapshots) {
    const file = path.join(directory, name);
    const saved = readFile(file);
    if (immutable && !saved.equals(contents)) {
      throw new Error("Original workspace changed or baseline was modified: " + file);
    }
  }
}

function initializeCopies(directory, snapshots, immutable) {
  if (!stat(directory)) {
    const staging = fs.mkdtempSync(path.join(path.dirname(directory), ".cs-"));
    try {
      for (const { name, contents } of snapshots) fs.writeFileSync(path.join(staging, name), contents);
      try {
        fs.renameSync(staging, directory);
      } catch (error) {
        if (!["EEXIST", "ENOTEMPTY"].includes(error.code)) throw error;
      }
    } finally {
      fs.rmSync(staging, { recursive: true, force: true });
    }
  }
  if (!stat(directory)?.isDirectory()) throw new Error("Expected a regular directory: " + directory);
  checkCopies(directory, snapshots, immutable);
}

function buildDebugContext(route, workspace, input) {
  const requested = path.resolve(route);
  if (path.basename(requested) !== "debugging.json") throw new Error("Expected a file named debugging.json.");
  const directory = fs.realpathSync(path.dirname(requested));
  const debuggingFile = path.join(directory, "debugging.json");
  const observations = readObservations(debuggingFile);
  const sourceFile = fs.realpathSync(workspace.file);
  const root = fs.realpathSync(workspace.output);
  rejectOverlap(directory, root, sourceFile);

  const output = path.join(directory, "debugging_list.json");
  const baselineDirectory = path.join(directory, "baseline");
  const candidateDirectory = path.join(directory, "candidates");
  const compilation = path.join(root, "compilation.tex");
  const snapshots = [
    { name: "compilation.tex", original: compilation, contents: readFile(compilation) },
    { name: "requirements.md", original: sourceFile, contents: input }
  ];
  const [compilationSnapshot, requirementsSnapshot] = snapshots.map(({ name, original, contents }) => ({
    original, copy: path.join(baselineDirectory, name), sha256: hash(contents)
  }));
  const baseline = { compilation: compilationSnapshot, requirements: requirementsSnapshot };
  const previous = stat(output) ? readJson(output) : undefined;
  if (previous) {
    if (Object.keys(baseline).some((key) => previous.baseline?.[key]?.original !== baseline[key].original ||
        previous.baseline[key].sha256 !== baseline[key].sha256)) {
      throw new Error("Original workspace changed since the baseline was created. Use a fresh debug workspace.");
    }
  }
  if (stat(baselineDirectory)) checkCopies(baselineDirectory, snapshots, true);

  const graph = path.join(root, "graph.json");
  const traceability = path.join(root, "modules", "traceability.json");
  const graphBytes = readFile(graph);
  const traceabilityBytes = readFile(traceability);
  const index = readGraph(graph, graphBytes, root);
  const sourceSha256 = sourceFingerprint(graphBytes, traceabilityBytes, index.values(),
    (file) => readFile(path.join(root, file)));
  if (previous && previous.workspace?.sourceSha256 !== sourceSha256) {
    throw new Error("Original CS sources, graph or traceability changed. Use a fresh debug workspace.");
  }
  loadTraceability(traceability, traceabilityBytes, index, readRequirements(workspace.requirements));
  const result = {
    ok: true, status: "context_ready", schemaVersion: version, output,
    workspace: { requirements: sourceFile, cs: root, graph, traceability, sourceSha256 },
    baseline,
    candidate: {
      compilation: path.join(candidateDirectory, "compilation.tex"),
      requirements: path.join(candidateDirectory, "requirements.md")
    },
    observations: observations.map((observation) => observationContext(observation, index, root))
  };

  initializeCopies(baselineDirectory, snapshots, true);
  initializeCopies(candidateDirectory, snapshots, false);
  writeDerived(directory, "debugging_list.json", JSON.stringify(result, null, 2) + "\n");
  return result;
}

module.exports = {
  buildDebugContext, hash, indexGraph, isObject, isText, readFile, readJson, readRequirements, sourceFingerprint,
  validateTraceability, version
};
