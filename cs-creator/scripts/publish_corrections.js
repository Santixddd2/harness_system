const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { isDeepStrictEqual } = require("node:util");
const { analyzeSources, componentsAt, parseSource } = require("./specification_sources");
const { compile } = require("./compile_specifications");
const { buildGraph } = require("./generate_dependency_graph");
const { parseWorkspace, workspaceSections } = require("./workspace");
const {
  hash, indexGraph, isObject, isText, readFile, readJson, readRequirements, sourceFingerprint,
  validateTraceability, version
} = require("./debug_workspace");

const tracePath = "modules/traceability.json";
const kinds = ["added", "modified", "removed"];
const caseId = /^ERR-[0-9]+$/;
const schemaId = /^[A-Za-z][A-Za-z0-9]*$/;
const json = (data) => Buffer.from(JSON.stringify(data, null, 2) + "\n");
const stat = (file) => fs.lstatSync(file, { throwIfNoEntry: false });

function directory(file) {
  if (!stat(file)?.isDirectory()) throw new Error("Expected a regular directory: " + file);
  return file;
}

function changeGroups(groups, label) {
  if (!isObject(groups) || Object.keys(groups).some((kind) => !kinds.includes(kind))) {
    throw new Error("Invalid " + label + " change groups.");
  }
  const seen = new Set();
  return Object.fromEntries(kinds.map((kind) => {
    const ids = groups[kind] ?? [];
    if (!Array.isArray(ids)) throw new Error("Invalid " + label + " change.");
    for (const id of ids) {
      if (!isText(id) || seen.has(id)) {
        throw new Error("Invalid or duplicate " + label + " change.");
      }
      seen.add(id);
    }
    return [kind, ids];
  }));
}

function difference(before, after, compare = isDeepStrictEqual) {
  return {
    added: [...after.keys()].filter((id) => !before.has(id)),
    modified: [...before.keys()].filter((id) => after.has(id) && !compare(before.get(id), after.get(id))),
    removed: [...before.keys()].filter((id) => !after.has(id))
  };
}

function validateCoverage(actual, declared, label) {
  for (const kind of kinds) {
    const supplied = [...new Set(declared.flatMap((entry) => entry[kind]))].sort();
    if (!isDeepStrictEqual([...actual[kind]].sort(), supplied)) {
      throw new Error("Approved " + label + " changes do not match the candidate (" + kind + ").");
    }
  }
}

function readCases(root, report, hashes) {
  const folder = directory(path.join(root, "cases"));
  const observations = new Set(report.observations.map(({ id }) => id));
  const changes = [];
  for (const file of fs.readdirSync(folder).sort()) {
    if (!file.endsWith(".json")) continue;
    const id = path.basename(file, ".json");
    if (!caseId.test(id) || !observations.has(id)) throw new Error("Unknown debugging case: " + id);
    const record = JSON.parse(readFile(path.join(folder, file)).toString("utf8"));
    if (!isObject(record) || record.id !== id || !Array.isArray(record.changes)) {
      throw new Error("Invalid debugging case: " + id);
    }
    if (!record.changes.length) continue;
    const { review } = record;
    if (review?.status !== "approved" || !isDeepStrictEqual(review.candidateSha256, hashes) ||
        review.changesSha256 !== hash(JSON.stringify(record.changes))) {
      throw new Error("Missing approval or approved bytes changed for " + id);
    }
    const modules = new Set();
    for (const update of record.changes) {
      if (!isObject(update) || !isText(update.module) || !isText(update.description) || modules.has(update.module)) {
        throw new Error("Expected a unique module and description for each change in " + id);
      }
      modules.add(update.module);
      const requirements = changeGroups(update.requirements ?? {}, "requirement");
      const schemas = changeGroups(update.schemas ?? {}, "schema");
      if (Object.values(schemas).flat().some((name) => !schemaId.test(name))) {
        throw new Error("Invalid schema name in " + id);
      }
      if (!Object.values(requirements).flat().length && !Object.values(schemas).flat().length &&
          update.technical === undefined && update.traceability === undefined) {
        throw new Error("Empty correction in " + id + " for " + update.module);
      }
      changes.push({ caseId: id, module: update.module, description: update.description,
        requirements, schemas, technical: update.technical, traceability: update.traceability });
    }
  }
  if (!changes.length) throw new Error("No approved corrections to publish.");
  return changes;
}

function validateDestination(route, report) {
  const original = fs.realpathSync(report.workspace.requirements);
  const cs = fs.realpathSync(report.workspace.cs);
  const destination = fs.realpathSync(route);
  directory(cs);
  if (![original, path.dirname(original), cs].includes(destination)) {
    throw new Error("Destination does not match the workspace recorded by --debug.");
  }
  const input = readFile(original);
  const workspace = parseWorkspace(original, input.toString("utf8"));
  if (fs.realpathSync(workspace.output) !== cs) throw new Error("The destination CS output directory changed.");
  return { cs, original, input };
}

function baselineAndCandidate(root, report) {
  const baseline = directory(path.join(root, "baseline"));
  const candidate = directory(path.join(root, "candidates"));
  const files = { compilation: "compilation.tex", requirements: "requirements.md" };
  const base = {}, next = {}, hashes = {};
  for (const [key, filename] of Object.entries(files)) {
    base[key] = readFile(path.join(baseline, filename));
    next[key] = readFile(path.join(candidate, filename));
    if (report.baseline?.[key]?.sha256 !== hash(base[key])) throw new Error("Baseline was modified: " + filename);
    hashes[key] = hash(next[key]);
  }
  return { base, next, hashes };
}

function sourceEdits(model, candidate, changes, folder) {
  const original = new Map(model.units.filter(({ schema }) => schema).map((unit) => [unit.schema, unit]));
  const proposed = new Map();
  for (const unit of candidate.units.filter(({ schema }) => schema)) {
    if (proposed.has(unit.schema)) throw new Error("Duplicate candidate schema: " + unit.schema);
    proposed.set(unit.schema, unit);
  }
  const actual = difference(original, proposed, (a, b) => a.source === b.source);
  validateCoverage(actual, changes.map(({ schemas }) => schemas), "schema");
  for (const kind of kinds) {
    for (const name of actual[kind]) {
      if (changes.filter(({ schemas }) => schemas[kind].includes(name)).length !== 1) {
        throw new Error("Ambiguous ownership for schema " + name);
      }
    }
  }

  const cases = path.join(folder, "cases");
  const added = new Set(actual.added);
  if (added.size) for (const file of fs.readdirSync(cases).filter((name) => name.endsWith(".tex")).sort()) {
    const fragment = parseSource(readFile(path.join(cases, file)).toString("utf8"), { tex: file });
    if (fragment.units.some(({ schema }) => added.has(schema))) {
      throw new Error("Candidate contains a diagnostic schema from " + file);
    }
  }

  const edits = new Map();
  for (const change of changes) {
    const { module, schemas } = change;
    if (!edits.has(module)) edits.set(module, { patches: [], additions: [] });
    const { patches, additions } = edits.get(module);
    for (const kind of ["modified", "removed"]) {
      for (const name of schemas[kind]) {
        const unit = original.get(name);
        if (unit.component.id !== module) throw new Error("Schema " + name + " belongs to " + unit.component.id);
        patches.push({ line: unit.at.line - 1, length: unit.source.split("\n").length,
          replacement: kind === "removed" ? [] : proposed.get(name).source.split("\n") });
      }
    }
    for (const name of schemas.added) additions.push(proposed.get(name).source);
  }
  return { edits, actual };
}

function editFormal(contents, { patches, additions }) {
  if (!patches.length && !additions.length) return contents;
  const source = contents.toString("utf8");
  const lines = source.split(/(?<=\n)/);
  const newline = source.match(/\r?\n/)?.[0] ?? "\n";
  for (const { line, length, replacement } of patches.sort((a, b) => b.line - a.line)) {
    const ending = lines[line + length - 1].endsWith("\n");
    const fragment = replacement.join(newline);
    lines.splice(line, length, ...(replacement.length ? [fragment + (ending ? newline : "")] : []));
  }
  const revised = lines.join("");
  if (!additions.length) return Buffer.from(revised);
  const end = /^[ \t]*\\end\{document\}[ \t]*(?:%[^\n]*)?\r?$/m.exec(revised);
  const offset = end?.index ?? revised.length;
  const prefix = revised.slice(0, offset);
  return Buffer.from(prefix + (prefix.endsWith("\n") ? newline : newline + newline) +
    additions.join("\n\n").replace(/\n/g, newline) + newline + revised.slice(offset));
}

function editTechnical(contents, edit, module) {
  if (!isObject(edit) || !isText(edit.before) || typeof edit.after !== "string" || edit.before === edit.after) {
    throw new Error("Expected an explicit technical replacement for " + module);
  }
  const text = contents.toString("utf8");
  const start = text.indexOf(edit.before);
  if (start < 0 || text.indexOf(edit.before, start + 1) !== -1) {
    throw new Error("Technical replacement is missing or ambiguous for " + module);
  }
  return Buffer.from(text.slice(0, start) + edit.after + text.slice(start + edit.before.length));
}

function updateTraceability(manifest, components, requirements, changes) {
  const modules = new Map(manifest.modules.map((node) => [node.id, node]));
  const originalLinks = new Map(manifest.modules.map((node) => [node.id, new Set(node.requirements.map(({ id }) => id))]));
  for (const node of modules.values()) {
    node.requirements = node.requirements.filter(({ id }) => requirements.has(id)).map((link) => ({
      ...link, description: requirements.get(link.id).description
    }));
    const removed = new Set(changes.filter(({ module }) => module === node.id).flatMap(({ schemas }) => schemas.removed));
    for (const link of node.requirements) {
      if (link.schemas?.some((schema) => removed.has(schema))) link.schemas = link.schemas.filter((schema) => !removed.has(schema));
    }
  }
  const updated = new Map();
  for (const { module, traceability } of changes) {
    if (traceability === undefined) continue;
    if (!Array.isArray(traceability) || !traceability.length) throw new Error("Invalid traceability edits for " + module);
    const { md, tex } = components.get(module);
    if (!modules.has(module)) modules.set(module, { id: module, md, tex, requirements: [] });
    const node = modules.get(module);
    for (const update of traceability) {
      const key = JSON.stringify([module, update?.id]);
      if (!isObject(update) || !requirements.has(update.id) || updated.has(key)) {
        throw new Error("Unknown or ambiguous traceability update for " + module);
      }
      updated.set(key, true);
      const links = node.requirements;
      const index = links.findIndex(({ id }) => id === update.id);
      if (update.remove === true) {
        if (index < 0) throw new Error("Missing traceability link to remove from " + module);
        links.splice(index, 1);
      } else {
        const link = { id: update.id, description: requirements.get(update.id).description,
          schemas: update.schemas ?? [], justification: update.justification };
        if (index < 0) links.push(link);
        else links[index] = link;
      }
    }
  }
  for (const change of changes) {
    for (const id of Object.values(change.requirements).flat()) {
      if (!originalLinks.get(change.module)?.has(id) &&
          !modules.get(change.module)?.requirements.some((link) => link.id === id)) {
        throw new Error("Requirement " + id + " has no traceability to " + change.module);
      }
    }
  }
  const changed = new Set(changes.flatMap(({ requirements: groups }) => Object.values(groups).flat()));
  for (const [module, node] of modules) {
    const attributed = new Set(changes.filter((change) => change.module === module)
      .flatMap(({ requirements: groups }) => Object.values(groups).flat()));
    for (const id of new Set([...originalLinks.get(module) ?? [], ...node.requirements.map((link) => link.id)])) {
      if (changed.has(id) && !attributed.has(id)) {
        throw new Error("Requirement " + id + " also affects " + module + ". Record its impact explicitly.");
      }
    }
  }
  return { ...manifest, modules: [...modules.values()] };
}

function fuzzCheck(files) {
  const local = path.join(os.homedir(), ".local", "bin", "fuzz");
  const binary = process.env.HAKU_FUZZ || (stat(local)?.isFile() ? local : "fuzz");
  for (const file of files) {
    const log = fs.openSync(file + ".fuzz.log", "w+");
    try {
      const result = spawnSync(binary, [file], {
        timeout: 30000, cwd: path.dirname(file), stdio: ["ignore", log, log]
      });
      if (result.status !== 0 || result.error) {
        const output = Buffer.alloc(16384);
        const count = fs.readSync(log, output, 0, output.length, 0);
        const detail = [result.error?.message, output.toString("utf8", 0, count).trim()].filter(Boolean).join("\n");
        throw new Error("Fuzz validation failed for " + path.basename(file) + (detail ? ": " + detail : ""));
      }
    } finally {
      fs.closeSync(log);
    }
  }
}

function currentFile(file) {
  return stat(file) ? readFile(file) : null;
}

function verifyFiles(files) {
  for (const [file, expected] of files) {
    if (!isDeepStrictEqual(currentFile(file), expected)) throw new Error("Destination changed: " + file);
  }
}

function applyFiles(writes, expected) {
  const stages = [], applied = [];
  try {
    for (const [file, contents] of writes) {
      const temporary = fs.mkdtempSync(path.join(path.dirname(file), ".cs-publish-"));
      const staged = path.join(temporary, "next");
      const backup = path.join(temporary, "original");
      const original = stat(file);
      stages.push({ file, temporary, staged, backup, original });
      fs.writeFileSync(staged, contents, { mode: original ? original.mode & 0o777 : 0o644 });
      if (original) {
        fs.chmodSync(staged, original.mode & 0o777);
        fs.linkSync(file, backup);
      }
    }
    verifyFiles(expected);
    for (const stage of stages) {
      verifyFiles(new Map([[stage.file, expected.get(stage.file)]]));
      fs.renameSync(stage.staged, stage.file);
      applied.push(stage);
    }
    verifyFiles(new Map([...expected, ...writes]));
  } catch (error) {
    error.rollbackErrors = [];
    for (const stage of applied.reverse()) {
      try {
        if (!isDeepStrictEqual(currentFile(stage.file), writes.get(stage.file))) {
          throw new Error("File changed externally after publication wrote it");
        }
        if (stage.original) fs.renameSync(stage.backup, stage.file);
        else fs.unlinkSync(stage.file);
      } catch (rollbackError) {
        stage.keep = true;
        error.rollbackErrors.push("Could not restore " + stage.file + ": " + rollbackError.message +
          ". Recovery directory: " + stage.temporary);
      }
    }
    throw error;
  } finally {
    for (const stage of stages) if (!stage.keep) fs.rmSync(stage.temporary, { recursive: true, force: true });
  }
}

function publicationRecords(changes, components, publicationId) {
  return changes.map(({ caseId: origin, module, requirements, schemas, description }) => {
    const component = components.get(module);
    if (!component) throw new Error("Unknown destination module: " + module);
    return { id: "change-" + hash(JSON.stringify([publicationId, origin, module])),
      publicationId, caseId: origin, module, requirements, schemas,
      specifications: { md: component.md, tex: component.tex }, description, status: "pending" };
  });
}

function preparePublication(root, report, destination, pendingFile) {
  const { cs, original, input } = destination;
  const { base, next, hashes } = baselineAndCandidate(root, report);
  const changes = readCases(root, report, hashes);
  const components = new Map(componentsAt(cs).map((node) => [node.id, node]));
  const publicationId = "publish-" + hash(JSON.stringify([
    original, cs, report.workspace.sourceSha256, hash(base.compilation), hash(base.requirements), hashes, changes
  ]));
  const records = publicationRecords(changes, components, publicationId);
  const existingPending = currentFile(pendingFile);
  const pending = existingPending ? readJson(pendingFile, existingPending) : { schemaVersion: version, changes: [] };
  if (!Array.isArray(pending.changes) || pending.changes.some((entry) => !isObject(entry) || !isText(entry.id)) ||
      new Set(pending.changes.map(({ id }) => id)).size !== pending.changes.length) {
    throw new Error("Invalid pending_changes.json change records.");
  }

  const result = {
    ok: true, status: "published", publicationId, cases: [...new Set(records.map((entry) => entry.caseId))],
    requirements: Object.fromEntries(kinds.map((kind) => [
      kind, [...new Set(records.flatMap((record) => record.requirements[kind]))].sort()
    ])),
    modules: records.map(({ module, caseId: origin, schemas, requirements }) => ({ module, caseId: origin, schemas, requirements })),
    filesUpdated: [], validation: {}, pendingChanges: pendingFile, errors: []
  };
  const known = new Set(pending.changes.filter((record) => record.publicationId === publicationId).map(({ id }) => id));
  if (known.size) {
    if (known.size !== records.length || records.some(({ id }) => !known.has(id))) {
      throw new Error("Incomplete or inconsistent record of this publication in pending_changes.json.");
    }
    return { ...result, status: "already_published", validation: { status: "previously_validated" } };
  }
  const occupiedIds = new Set(pending.changes.map(({ id }) => id));
  if (records.some(({ id }) => occupiedIds.has(id))) throw new Error("Conflicting pending change identifier.");

  const compilation = path.join(cs, "compilation.tex");
  const graphFile = path.join(cs, "graph.json");
  const traceFile = path.join(cs, tracePath);
  const graphBytes = readFile(graphFile);
  const traceBytes = readFile(traceFile);
  const current = readFile(compilation);
  const snapshot = new Map([[original, input], [compilation, current], [graphFile, graphBytes],
    [traceFile, traceBytes], [pendingFile, existingPending]]);
  for (const { md, tex } of components.values()) {
    for (const name of [md, tex]) snapshot.set(path.join(cs, name), readFile(path.join(cs, name)));
  }
  if (report.baseline.compilation.original !== compilation || report.baseline.requirements.original !== original ||
      !base.compilation.equals(current) || !base.requirements.equals(input) ||
      report.workspace.sourceSha256 !== sourceFingerprint(graphBytes, traceBytes, components.values(),
        (name) => snapshot.get(path.join(cs, name)))) {
    throw new Error("Destination changed since the debug baseline was recorded.");
  }

  const baselineSections = workspaceSections(base.requirements.toString("utf8"));
  const candidateSections = workspaceSections(next.requirements.toString("utf8"));
  parseWorkspace(original, next.requirements.toString("utf8"));
  if ([0, 1, 3].some((index) => baselineSections[index] !== candidateSections[index]) ||
      !isDeepStrictEqual(outsideRequirementRows(baselineSections[2]), outsideRequirementRows(candidateSections[2]))) {
    throw new Error("Publish supports edits to requirement rows only in requirements.md.");
  }
  const originalRequirements = readRequirements(baselineSections[2]);
  const requirements = readRequirements(candidateSections[2]);
  const requirementDiff = difference(originalRequirements, requirements);
  validateCoverage(requirementDiff, changes.map((ch) => ch.requirements), "requirement");
  if (!Object.values(requirementDiff).flat().length && !base.requirements.equals(next.requirements)) {
    throw new Error("Candidate requirements changed without a publishable requirement edit.");
  }

  const model = analyzeSources(cs);
  const compiled = compile(model);
  if (!compiled.ok || !Buffer.from(compiled.document).equals(base.compilation)) {
    throw new Error("Original source pairs do not reproduce the debug baseline.");
  }
  const compiledBase = parseSource(base.compilation.toString("utf8"), { tex: "baseline/compilation.tex" });
  const candidate = parseSource(next.compilation.toString("utf8"), { tex: "candidates/compilation.tex" });
  const outsideSchemas = (document) => document.units.filter(({ schema }) => !schema).map(({ source }) => source);
  const comments = (document) => document.comments.map(({ text }) => text)
    .filter((text) => !/^% source: [A-Za-z0-9_./-]+:\d+ component: [A-Za-z][A-Za-z0-9_-]*$/.test(text));
  if (candidate.imports.length || !isDeepStrictEqual(outsideSchemas(compiledBase), outsideSchemas(candidate)) ||
      !isDeepStrictEqual(comments(compiledBase), comments(candidate))) {
    throw new Error("Candidate edits outside named schema paragraphs require an explicit source revision.");
  }
  const { edits, actual } = sourceEdits(model, candidate, changes, root);
  const graph = readJson(graphFile, graphBytes);
  validateTraceability(readJson(traceFile, traceBytes), indexGraph(graph, cs), originalRequirements);
  const traceability = updateTraceability(readJson(traceFile, traceBytes), components, requirements, changes);

  const writes = new Map();
  function plan(file, contents) {
    if (!isDeepStrictEqual(snapshot.get(file), contents)) writes.set(file, contents);
  }
  const staged = fs.mkdtempSync(path.join(os.tmpdir(), "cs-publish-"));
  try {
    for (const { id, md, tex } of components.values()) {
      const mdFile = path.join(cs, md);
      let prose = snapshot.get(mdFile);
      for (const change of changes.filter((ch) => ch.module === id && ch.technical !== undefined)) {
        prose = editTechnical(prose, change.technical, id);
      }
      const texFile = path.join(cs, tex);
      const formal = edits.has(id) ? editFormal(snapshot.get(texFile), edits.get(id)) : snapshot.get(texFile);
      fs.mkdirSync(path.join(staged, path.dirname(md)), { recursive: true });
      fs.writeFileSync(path.join(staged, md), prose);
      fs.writeFileSync(path.join(staged, tex), formal);
      plan(mdFile, prose);
      plan(texFile, formal);
    }
    const revised = analyzeSources(staged);
    const rebuilt = compile(revised);
    if (!rebuilt.ok) throw new Error("Corrected source pairs fail compilation: " + JSON.stringify(rebuilt));
    const paragraphs = (units) => units.map(({ source }) => source).sort();
    if (!isDeepStrictEqual(paragraphs(revised.units), paragraphs(candidate.units))) {
      throw new Error("Reconstructed compilation differs from the approved model.");
    }
    const newGraph = buildGraph(revised);
    if (newGraph.unresolvedReferences.length || newGraph.ambiguousReferences.length || newGraph.architecturalViolations.length) {
      throw new Error("Corrected source pairs violate the graph contract: " + JSON.stringify(newGraph.architecturalViolations));
    }
    validateTraceability(traceability, indexGraph(newGraph, staged), requirements);
    const rebuiltFile = path.join(staged, "compilation.tex");
    const approvedFile = path.join(staged, "approved.tex");
    fs.writeFileSync(rebuiltFile, rebuilt.document);
    fs.writeFileSync(approvedFile, next.compilation);
    fuzzCheck([approvedFile, rebuiltFile]);

    const sameGraph = isDeepStrictEqual(graph, newGraph);
    if (!sameGraph) plan(graphFile, json(newGraph));
    if (!isDeepStrictEqual(readJson(traceFile, traceBytes), traceability)) plan(traceFile, json(traceability));
    plan(original, next.requirements);
    if (!writes.size) throw new Error("Approved cases contain no effective source changes.");
    writes.set(compilation, Buffer.from(rebuilt.document));
    // The pending record is the final write in the transaction.
    plan(pendingFile, json({ ...pending, changes: [...pending.changes, ...records] }));
    applyFiles(writes, snapshot);
    return { ...result, filesUpdated: [...writes.keys()], validation: {
      compilation: "passed", candidateCorrespondence: "passed", fuzz: "passed",
      graph: sameGraph ? "unchanged" : "updated", formalSchemas: actual
    } };
  } finally {
    fs.rmSync(staged, { recursive: true, force: true });
  }
}

function outsideRequirementRows(section) {
  const lines = section.split("\n");
  const header = lines.findIndex((line) => /^\s*\|\s*ID\s*\|\s*Origin\s*\|\s*Statement\s*\|\s*$/.test(line));
  if (header < 0) throw new Error("Expected the requirements table.");
  let end = header + 2;
  while (end < lines.length && /^\s*\|.*\|\s*$/.test(lines[end])) end++;
  return [lines.slice(0, header + 2), lines.slice(end)];
}

function publishCorrections(sourceRoute, destinationRoute) {
  const root = directory(fs.realpathSync(sourceRoute));
  const report = readJson(path.join(root, "debugging_list.json"));
  if (report.ok !== true || report.status !== "context_ready" || !Array.isArray(report.observations)) {
    throw new Error("Run --debug successfully before publishing corrections.");
  }
  const destination = validateDestination(destinationRoute, report);
  const pendingFile = path.join(destination.cs, "pending_changes.json");
  const lock = path.join(destination.cs, ".cs-publish.lock");
  try {
    fs.mkdirSync(lock);
  } catch (error) {
    if (error.code === "EEXIST") throw new Error("A publication is already locked for this CS: " + lock);
    throw error;
  }
  try {
    return preparePublication(root, report, destination, pendingFile);
  } finally {
    fs.rmdirSync(lock);
  }
}

module.exports = { publishCorrections };
