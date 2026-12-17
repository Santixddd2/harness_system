const fs = require("node:fs");
const path = require("node:path");
const { parse } = require("yaml");
const { analyzeSources, componentsAt } = require("./specification_sources");
const { compile } = require("./compile_specifications");
const { buildDebugContext } = require("./debug_workspace");

const creator = path.resolve(__dirname, "..");

function requirementsFile(route) {
  const file = path.resolve(route);
  const info = fs.statSync(file, { throwIfNoEntry: false });
  if (info?.isFile() && /\.md$/i.test(file)) return file;
  if (!info?.isDirectory()) throw new Error(`Expected a requirements Markdown file or directory: ${file}`);
  const candidates = fs.readdirSync(file, { withFileTypes: true })
    .filter((entry) => entry.isFile() && /\.md$/i.test(entry.name));
  if (candidates.length !== 1) {
    throw new Error(`Expected exactly one Markdown file in ${file}. Pass the requirements file directly if ambiguous.`);
  }
  return path.join(file, candidates[0].name);
}

function workspaceSections(markdown) {
  const sections = [{ name: "problem", lines: [] }];
  let fence;
  for (const line of markdown.split(/\r?\n/)) {
    const marker = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
    if (marker && !fence) fence = marker[1];
    else if (marker && marker[1][0] === fence?.[0] && marker[1].length >= fence.length && !marker[2].trim()) {
      fence = undefined;
    } else if (!fence) {
      const heading = /^ {0,3}##\s+(.+?)\s*#*\s*$/.exec(line);
      if (heading) {
        sections.push({ name: heading[1], lines: [] });
        continue;
      }
    }
    sections.at(-1).lines.push(line);
  }
  if (fence || sections.map(({ name }) => name).join("|") !== "problem|Definitions|Requirements|Technical Specifications") {
    throw new Error("Expected Definitions, Requirements, and Technical Specifications in that order, with closed code fences.");
  }
  return sections.map(({ lines }) => lines.join("\n").trim());
}
function loadWorkspace(route) {
  const file = requirementsFile(route);
  return parseWorkspace(file, fs.readFileSync(file, "utf8"));
}

function parseWorkspace(file, markdown) {
  const directory = path.dirname(file);
  const [problem, definitions, requirements, technicalBlock] = workspaceSections(markdown);
  if (!problem.replace(/^#\s+[^\n]+/m, "").trim() || !definitions || !requirements) {
    throw new Error("Expected a problem description, definitions, and requirements.");
  }
  const yaml = /^(`{3,}|~{3,})ya?ml[ \t]*\n([\s\S]*?)\n {0,3}\1[ \t]*$/i.exec(technicalBlock);
  if (!yaml) throw new Error("Technical Specifications must contain a fenced YAML dictionary.");
  const technical = parse(yaml[2], { maxAliasCount: 0, stringKeys: true });
  if (!technical || typeof technical !== "object" || Array.isArray(technical)) {
    throw new Error("Technical Specifications must be a YAML dictionary.");
  }
  function resolve(value, field) {
    if (typeof value !== "string" || !value.trim() || value.includes("\0")) {
      throw new Error(`${field} must be a nonempty path.`);
    }
    return path.resolve(directory, value);
  }
  const output = resolve(Object.hasOwn(technical, "cs_output_directory") ? technical.cs_output_directory : "CS", "cs_output_directory");
  const repository = technical.repository?.path === undefined ? null : resolve(technical.repository.path, "repository.path");
  return { file, problem, definitions, requirements, technical, output, repository };
}

function prepareRun(route) {
  const workspace = loadWorkspace(route);
  const { output } = workspace;
  return {
    ok: false,
    status: "handoff_required",
    message: "Run the CS-Creator workflow in an agent session with Z-Spec MCP to obtain a formal result.",
    handoff: {
      workflow: path.join(creator, "descriptions/CS_CREATOR.md"),
      config: path.join(creator, "config.json"),
      workspace,
      expected_artifacts: {
        compilation: path.join(output, "compilation.tex"),
        graph: path.join(output, "graph.json"),
        traceability: path.join(output, "modules", "traceability.json"),
        feedback: path.join(output, "feedback.md")
      }
    }
  };
}

function getCompilation(route) {
  const { file, output } = loadWorkspace(route);
  const compilation = path.join(output, "compilation.tex");
  const info = fs.lstatSync(compilation, { throwIfNoEntry: false });
  if (!info?.isFile()) throw new Error(`Compiled specification not found: ${compilation}`);
  const modules = path.join(output, "modules");
  const inputs = [file];
  for (const { md, tex } of componentsAt(output)) inputs.push(path.join(output, md), path.join(output, tex));
  const newer = inputs.find((input) => fs.statSync(input).mtimeMs > info.mtimeMs);
  if (newer) throw new Error(`Compilation may be stale because this input is newer: ${newer}`);
  if (fs.statSync(modules).mtimeMs > info.mtimeMs) {
    const traceability = path.join(modules, "traceability.json");
    // Publishing traceability touches modules/ even though it adds no Z source.
    const current = fs.lstatSync(traceability, { throwIfNoEntry: false })?.isFile() && compile(analyzeSources(output));
    if (!current?.ok || !fs.readFileSync(compilation).equals(Buffer.from(current.document))) {
      throw new Error(`Compilation may be stale because this input is newer: ${modules}`);
    }
  }
  return compilation;
}

function prepareDebug(route, workspaceRoute) {
  const file = requirementsFile(workspaceRoute);
  const input = fs.readFileSync(file);
  return buildDebugContext(route, parseWorkspace(file, input.toString("utf8")), input);
}

module.exports = { prepareRun, getCompilation, prepareDebug, parseWorkspace, workspaceSections };
