#!/usr/bin/env node
const path = require("node:path");
const { directory, readJson } = require("./core/core");
const Summoner = require("./core/summoner");

function parseArguments([command, route, separator, count, ...rest]) {
  if (!route?.trim() || rest.length || !["-execute", "--execute_pending", "-getmemory"].includes(command) ||
    (command !== "-getmemory" && separator !== undefined) ||
    (separator !== undefined && (separator !== "--" || !/^[1-9]\d*$/.test(count ?? "") || !Number.isSafeInteger(Number(count))))) {
    throw new Error('Usage: Haku -execute "/path/to/harness", Haku --execute_pending "/path/to/harness", or Haku -getmemory "/path/to/harness" [-- 5]');
  }
  return { command, route, limit: count === undefined ? undefined : Number(count) };
}

async function run(args, options = {}) {
  const parsed = parseArguments(args);
  const route = directory(parsed.route);
  if (parsed.command === "-getmemory") return Summoner.getMemory(route, parsed.limit, options.memoryDirectory);
  const config = options.config ?? readJson(path.join(__dirname, "config.json"));
  return new Summoner(config, options).execute(route, { pendingOnly: parsed.command === "--execute_pending" });
}

async function main(args = process.argv.slice(2)) {
  try {
    const result = await run(args);
    console.log(JSON.stringify(result, null, 2));
    if (!result.ok) process.exitCode = 1;
  } catch (error) {
    console.log(JSON.stringify({ ok: false, status: "error", error: error.message }, null, 2));
    process.exitCode = 1;
  }
}

if (require.main === module) void main();
module.exports = main;
module.exports.parseArguments = parseArguments;
module.exports.run = run;
