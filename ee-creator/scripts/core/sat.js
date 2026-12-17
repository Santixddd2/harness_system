const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawn } = require("node:child_process");
const { wrap } = require("node:module");
const { Script } = require("node:vm");
const { sha256 } = require("./core");

const header = "// haku-sat: ";
const safeEnv = () => Object.fromEntries(["PATH", "LANG", "LC_ALL", "SYSTEMROOT"]
  .filter((key) => process.env[key]).map((key) => [key, process.env[key]]));

function satSource(file) {
  if (!fs.lstatSync(file).isFile()) throw new Error("SAT must be a regular file");
  return fs.readFileSync(file);
}

function reviewSAT(cs, component, active, minimumVersion = 1) {
  const folder = path.join(cs.root, path.dirname(component.tex));
  if (fs.realpathSync(folder) !== folder) throw new Error("Invalid SAT directory");
  const names = fs.readdirSync(folder);
  const versions = names.map((name) => /^sat\.v([1-9]\d*)\.js$/.exec(name))
    .filter(Boolean).map((match) => Number(match[1])).filter(Number.isSafeInteger).sort((a, b) => b - a);
  const latest = versions[0] ?? 0;
  const next = Math.max(latest + 1, (active?.version ?? 0) + 1, minimumVersion);
  if (!Number.isSafeInteger(next)) throw new Error("SAT version limit exceeded");
  const handoff = {
    module_id: component.id,
    markdown: path.join(cs.root, component.md),
    specification: path.join(cs.root, component.tex),
    architecture: [cs.architecture.md, cs.architecture.tex].map((file) => path.join(cs.root, file)),
    prerequisites: component.ancestors.map((id) => {
      const dependency = cs.modules.get(id);
      return [dependency.md, dependency.tex].map((file) => path.join(cs.root, file));
    }),
    context_signature: component.context,
    version: next,
    output: path.join(folder, "sat.v" + next + ".js")
  };
  try {
    if (active?.version) {
      const previous = path.join(folder, "sat.v" + active.version + ".js");
      if (!fs.existsSync(previous) || sha256(satSource(previous)) !== active.signature) {
        throw new Error("Active SAT changed or disappeared. Restore its original bytes before reviewing a new version");
      }
    }
    if (!latest) throw new Error("A principal agent must provide a reviewed SAT");
    if (latest < minimumVersion) throw new Error("Published requirements need a new reviewed SAT version");
    const filename = "sat.v" + latest + ".js";
    const file = path.join(folder, filename);
    const source = satSource(file);
    const first = source.toString("utf8").split(/\r?\n/, 1)[0];
    if (!first.startsWith(header)) throw new Error("SAT review metadata is missing");
    const review = JSON.parse(first.slice(header.length));
    if (review.context_signature !== component.context || typeof review.reason !== "string" || !review.reason.trim()) {
      throw new Error("SAT review metadata does not match the current specification context");
    }
    if (active?.version === latest && active.context_signature === component.context) return { active };
    try {
      new Script(wrap(source.toString("utf8")), { filename });
    } catch {
      throw new Error("SAT failed JavaScript syntax validation");
    }
    return { active: { version: latest, path: path.relative(cs.root, file), signature: sha256(source),
      context_signature: component.context, reason: review.reason, status: "pending", last_result: null } };
  } catch (error) {
    return { handoff: { ...handoff, reason: error.message } };
  }
}

function validateResult(parsed, moduleId, version) {
  const results = parsed?.results;
  if (parsed?.module_id !== moduleId || parsed.sat_version !== version || !Array.isArray(results) || !results.length) {
    throw new Error("SAT result has an incorrect identity or contains no acceptance cases");
  }
  if (results.some((row) => !row || typeof row.requirement_id !== "string" || !row.requirement_id.trim() ||
    typeof row.property !== "string" || !row.property.trim() || !["passed", "failed"].includes(row.status) ||
    (row.feedback !== undefined && typeof row.feedback !== "string"))) {
    throw new Error("SAT result contains an invalid acceptance case");
  }
  const passed = results.filter((row) => row.status === "passed").length;
  const summary = { total: results.length, passed, failed: results.length - passed };
  const status = summary.failed ? "failed" : "passed";
  if (parsed.status !== status || !Object.entries(summary).every(([key, value]) => parsed.summary?.[key] === value)) {
    throw new Error("SAT result status and counters disagree with its cases");
  }
  return { module_id: moduleId, sat_version: version, status, summary,
    results: results.map(({ requirement_id, property, status, expected, actual, feedback }) =>
      ({ requirement_id, property, status, expected, actual, feedback })) };
}

function runTest(executable, output, cwd, env, timeout) {
  const fd = fs.openSync(output, "wx", 0o600);
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [executable], { cwd, env, stdio: ["ignore", fd, "ignore"],
      timeout, killSignal: "SIGKILL" });
    child.once("error", () => reject(new Error("Could not start the SAT process")));
    child.once("close", (code, signal) => {
      if (code === 0) resolve();
      else reject(new Error("SAT process failed (" + (signal ?? code) + ")"));
    });
  }).finally(() => fs.closeSync(fd));
}

async function executeSAT(cs, component, active, workspace, timeout) {
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "haku-sat-"));
  try {
    const file = path.join(cs.root, active.path);
    const source = satSource(file);
    if (sha256(source) !== active.signature) throw new Error("Reviewed SAT changed before execution");
    const executable = path.join(scratch, "sat.js");
    fs.writeFileSync(executable, source, { mode: 0o400, flag: "wx" });
    const output = path.join(scratch, "result.json");
    await runTest(executable, output, workspace, { ...safeEnv(), HAKU_WORKSPACE: workspace,
      HAKU_MODULE_ID: component.id, HAKU_SAT_VERSION: String(active.version) }, timeout);
    if (fs.statSync(output).size > 1024 * 1024) throw new Error("SAT result exceeds 1 MiB");
    if (sha256(satSource(file)) !== active.signature) throw new Error("Reviewed SAT changed during execution");
    return validateResult(JSON.parse(fs.readFileSync(output, "utf8")), component.id, active.version);
  } finally {
    fs.rmSync(scratch, { recursive: true, force: true });
  }
}

module.exports = { reviewSAT, executeSAT };
