const { prepareRun, getCompilation, prepareDebug } = require("./workspace");
const { publishCorrections } = require("./publish_corrections");

const help = `Usage:
  HakuCs -run "/path/to/requirements"         Prepare a CS-Creator agent handoff (JSON)
  HakuCs -getCompile "/path/to/requirements"  Print the absolute compilation path
  HakuCs --debug "/path/to/debugging.json" --workspace "/path/to/requirements"
  HakuCs --publish "/path/to/debug-workspace" --workspace "/path/to/harness"
  HakuCs --help

Use a Markdown file or a directory with exactly one Markdown file.
Exit codes: 0 success, 1 error, 2 agent handoff required.`;

function main(args = process.argv.slice(2)) {
  if (args.length === 1 && ["--help", "-h"].includes(args[0])) {
    console.log(help);
    return;
  }
  const [command, route, workspaceFlag, workspaceRoute] = args;
  const isRun = command === "-run";
  const isDebug = command === "--debug";
  const isPublish = command === "--publish";

  try {
    if (isDebug || isPublish) {
      if (args.length !== 4 || !route?.trim() || workspaceFlag !== "--workspace" || !workspaceRoute?.trim()) {
        const usage = isDebug ? '"/path/to/debugging.json" --workspace "/path/to/requirements"' :
          '"/path/to/debug-workspace" --workspace "/path/to/harness"';
        throw new Error(`Expected ${command} ${usage}.`);
      }
      const action = isDebug ? prepareDebug : publishCorrections;
      console.log(JSON.stringify(action(route, workspaceRoute), null, 2));
      return;
    }
    if (args.length !== 2 || !route?.trim() || (!isRun && command !== "-getCompile")) {
      throw new Error('Expected a command and a requirements path. See HakuCs --help.');
    }
    if (isRun) {
      console.log(JSON.stringify(prepareRun(route), null, 2));
      process.exitCode = 2;
    } else {
      console.log(getCompilation(route));
    }
  } catch (error) {
    const result = { ok: false, status: "error", error: error.diagnostic?.message ?? error.message };
    if (isPublish) result.errors = [result.error, ...(error.rollbackErrors ?? [])];
    if (isRun || isDebug || isPublish) console.log(JSON.stringify(result, null, 2));
    else console.error(`HakuCs: ${result.error}`);
    process.exitCode = 1;
  }
}

if (require.main === module) main();
module.exports = main;
