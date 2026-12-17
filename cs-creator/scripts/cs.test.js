const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const {spawnSync} = require("node:child_process");
const {createHash} = require("node:crypto");
const {test} = require("node:test");
const {analyzeSources} = require("./specification_sources");
const {compile, compileSpecifications} = require("./compile_specifications");
const {buildGraph, generateDependencyGraph} = require("./generate_dependency_graph");

const zed = (body) => "\\begin{zed}\n" + body + "\n\\end{zed}\n";
const schema = (name, body) => "\\begin{schema}{" + name + "}\n" + body + "\n\\end{schema}\n";
const axdef = (body) => "\\begin{axdef}\n" + body + "\n\\end{axdef}\n";
function fixture(t, architecture, modules) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(),"cs-v1-test-"));
  t.after(() => fs.rmSync(root,{recursive:true,force:true}));
  fs.mkdirSync(path.join(root,"modules"));
  for (const [id,tex] of Object.entries({architecture,...modules})) {
    const dir = path.join(root,id === "architecture" ? id : "modules/" + id);
    fs.mkdirSync(dir);
    fs.writeFileSync(path.join(dir,id + ".md"),"# " + id + "\n");
    fs.writeFileSync(path.join(dir,id + ".tex"),tex);
  }
  return root;
}

function invokeCli(root, ...args) {
  const files = ["stdout", "stderr"].map((name) => path.join(root, name));
  const fds = files.map((file) => fs.openSync(file, "w"));
  try {
    const result = spawnSync(path.join(__dirname, "../bin/cs.js"), args, { stdio: ["ignore", ...fds] });
    const [stdout, stderr] = files.map((file) => fs.readFileSync(file, "utf8"));
    return { ...result, stdout, stderr };
  } finally {
    for (const fd of fds) fs.closeSync(fd);
  }
}

test("HakuCs prepares the agent handoff and retrieves an existing compilation read-only", (t) => {
  const root = fixture(t, zed("[ITEM]"), {});
  const directory = path.join(root, "project requirements");
  fs.mkdirSync(directory);
  const file = path.join(directory, "requirements doc.md");
  const template = fs.readFileSync(path.join(__dirname, "../descriptions/REQUIREMENTS_WORKSPACE.md"), "utf8");
  fs.writeFileSync(file, template.replace("cs_output_directory: ./CS", 'cs_output_directory: ".."'));
  const cli = (...args) => invokeCli(root, ...args);

  const run = cli("-run", directory);
  assert.equal(run.status, 2, run.stderr || run.stdout);
  const result = JSON.parse(run.stdout);
  assert.equal(result.ok, false);
  assert.equal(result.status, "handoff_required");
  assert.equal(result.handoff.workspace.file, file);
  assert.equal(result.handoff.workspace.repository, path.join(directory, "target-project"));
  assert.match(result.handoff.workspace.problem, /intended capability/);
  assert.match(result.handoff.workspace.requirements, /R-001/);
  assert.match(result.handoff.workspace.definitions, /DE-001/);

  const compilation = path.join(root, "compilation.tex");
  assert.equal(result.handoff.expected_artifacts.compilation, compilation);
  const missing = cli("-getCompile", file);
  assert.equal(missing.status, 1);
  assert.equal(missing.stdout, "");
  assert.match(missing.stderr, /Compiled specification not found/);
  assert.equal(fs.existsSync(compilation), false);

  assert.equal(compileSpecifications(root).ok, true);
  assert.equal(generateDependencyGraph(root).ok, true);
  const before = fs.statSync(compilation);
  const found = cli("-getCompile", file);
  assert.equal(found.status, 0, found.stderr);
  assert.equal(found.stdout, compilation + "\n");
  assert.equal(fs.statSync(compilation).mtimeMs, before.mtimeMs);

  const newer = new Date(before.mtimeMs + 2000);
  fs.utimesSync(path.join(root, "architecture/architecture.tex"), newer, newer);
  const stale = cli("-getCompile", file);
  assert.equal(stale.status, 1);
  assert.equal(stale.stdout, "");
  assert.match(stale.stderr, /may be stale/);
});

test("HakuCs validates arguments, requirements paths, and YAML", (t) => {
  const root = fixture(t, zed("[ITEM]"), {});
  const cli = (...args) => invokeCli(root, ...args);
  assert.equal(cli("--help").status, 0);
  assert.match(cli("-unknown", root).stderr, /HakuCs --help/);
  assert.equal(cli("-getCompile", root, "extra").status, 1);
  const missing = cli("-run", path.join(root, "missing.md"));
  assert.equal(missing.status, 1);
  assert.match(JSON.parse(missing.stdout).error, /Expected a requirements Markdown file/);
  const file = path.join(root, "requirements.md");
  const template = fs.readFileSync(path.join(__dirname, "../descriptions/REQUIREMENTS_WORKSPACE.md"), "utf8");
  fs.writeFileSync(file, template.replace("project: example", "project: ["));
  assert.equal(cli("-run", file).status, 1);
  fs.writeFileSync(path.join(root, "other.md"), template);
  assert.match(JSON.parse(cli("-run", root).stdout).error, /exactly one Markdown file/);
});

test("CLI compiles cross-file types, functions, inclusions, and compositions reproducibly", (t) => {
  const root = fixture(t,zed("[ITEM]"),{
    A: schema("Combined","Store \\\\\n Observer") + zed("Together == Store \\land Observer"),
    B: axdef("rank : ITEM \\fun \\nat") + schema("Store","items : \\finset ITEM"),
    C: schema("Observer","Store \\\\\n value! : \\nat\n\\where\n\\forall candidate : items @ rank~candidate \\geq 0")
  });
  const original = fs.readFileSync(path.join(root,"modules/A/A.tex"));
  fs.writeFileSync(path.join(root,"compilation.tex"),"old compilation");
  fs.writeFileSync(path.join(root,"architecture/compilation.tex"),"ignored nested output");
  const cli = spawnSync(process.execPath,[path.join(__dirname,"compile_specifications.js"),root],{encoding:"utf8"});
  assert.equal(cli.status,0,cli.stderr || cli.stdout);
  const {mapping} = compile(analyzeSources(root));
  const output = fs.readFileSync(path.join(root,"compilation.tex"),"utf8");
  assert.equal(compileSpecifications(root).ok,true);
  assert.equal(fs.readFileSync(path.join(root,"compilation.tex"),"utf8"),output);
  assert.deepEqual(fs.readFileSync(path.join(root,"modules/A/A.tex")),original);
  assert.match(output,/\\usepackage\{fuzz\}/);
  assert.doesNotMatch(output,/old compilation|ignored nested output/);
  assert.ok(output.indexOf("\\begin{schema}{Store}") < output.indexOf("\\begin{schema}{Observer}"));
  assert.ok(output.indexOf("\\begin{schema}{Observer}") < output.indexOf("\\begin{schema}{Combined}"));
  const combined = mapping.find(({component}) => component === "A");
  assert.equal(output.split("\n")[combined.compilationStart - 1],"\\begin{schema}{Combined}");
  assert.equal(combined.sourceLine,1);
});

test("fails on ambiguous and unresolved global symbols or unsupported notation", (t) => {
  const duplicate = fixture(t,zed("[ITEM]"),{A:zed("[ITEM]")});
  assert.equal(compile(analyzeSources(duplicate)).ambiguousReferences[0].symbol,"ITEM");
  assert.equal(buildGraph(analyzeSources(duplicate)).ambiguousReferences.length,1);
  const unresolved = fixture(t,zed("[ITEM]"),{A:schema("Missing","x : Unknown")});
  assert.equal(compileSpecifications(unresolved).unresolvedReferences[0].symbol,"Unknown");
  assert.equal(buildGraph(analyzeSources(unresolved)).unresolvedReferences.length,1);
  assert.equal(fs.existsSync(path.join(unresolved,"compilation.tex")),false);
  const unsupported = fixture(t,zed("[ITEM]"),{A:zed("Alias == \\custom ITEM")});
  assert.throws(() => compileSpecifications(unsupported), (error) =>
    error.diagnostic.code === "UNSUPPORTED_TOKEN" && error.diagnostic.location.column === 10);
});

test("resolves imports, composed schema fields, Delta, Xi, and quantified shadowing", (t) => {
  const root = fixture(t,"% R-001\n" + zed("[ITEM]"),{
    foundation: axdef("rank : ITEM \\fun \\nat") + schema("Base","entry : ITEM") +
      zed("ReadBase == Base \\land Base"),
    independent: zed("local == 0"),
    search: "\\input{../foundation/foundation}\n" +
      schema("Read","\\Xi ReadBase \\\\\n result! : \\nat\n\\where\n" +
      "result! = rank~entry \\\\\n result! = rank~entry' \\\\\n \\forall local : \\nat @ local \\geq 0") +
      schema("Update","\\Delta Base\n\\where\n entry' = entry")
  });
  assert.equal(compileSpecifications(root).ok,true);
  const cli = spawnSync(process.execPath,[path.join(__dirname,"generate_dependency_graph.js"),root],{encoding:"utf8"});
  assert.equal(cli.status,0,cli.stderr || cli.stdout);
  const first = fs.readFileSync(path.join(root,"graph.json"),"utf8");
  assert.equal(generateDependencyGraph(root).ok,true);
  assert.equal(fs.readFileSync(path.join(root,"graph.json"),"utf8"),first);
  const graph = JSON.parse(first);
  assert.deepEqual(graph.executionGroups,[["architecture","independent"],["foundation"],["search"]]);
  assert.deepEqual(graph.executionOrder,graph.executionGroups.flat());
  assert.equal(graph.edges.some(({target}) => target === "independent"),false);
  assert.equal(graph.edges.filter(({symbol,kind}) => symbol === "rank" && kind === "function_application").length,2);
  for (const kind of ["latex_import","delta_schema","xi_schema"]) assert.ok(graph.edges.some((edge) => edge.kind === kind));
  assert.equal(graph.unresolvedReferences.length,0);
  const evidence = graph.edges.find(({symbol}) => symbol === "rank").location;
  assert.equal(evidence.file,"modules/search/search.tex");
  assert.equal(evidence.declaration,"Read");
  assert.ok(evidence.line > 0 && evidence.column > 0);
});

test("detects forbidden edges and cycles while scheduling permitted cyclic groups", (t) => {
  const modules = {A:zed("[TYPEA]") + schema("UsesB","value : TYPEB"),
    B:zed("[TYPEB]") + schema("UsesA","value : TYPEA"),C:zed("[TYPEC]")};
  const denied = fixture(t,"% cs: deny A -> B\n" + zed("[ITEM]"),modules);
  assert.equal(compileSpecifications(denied).ok,true);
  const rejected = generateDependencyGraph(denied);
  assert.equal(rejected.ok,false);
  assert.deepEqual(rejected.graph.cycles,[["A","B"]]);
  assert.deepEqual(rejected.graph.architecturalViolations.map(({code}) => code),["FORBIDDEN_DEPENDENCY","FORBIDDEN_CYCLE"]);
  assert.equal(fs.existsSync(path.join(denied,"graph.json")),false);
  const allowed = fixture(t,"% cs: cycles allow\n" + zed("[ITEM]"),modules);
  assert.equal(compileSpecifications(allowed).ok,true);
  assert.equal(generateDependencyGraph(allowed).ok,true);
  const graph = JSON.parse(fs.readFileSync(path.join(allowed,"graph.json"),"utf8"));
  assert.equal(graph.executionOrder,null);
  assert.deepEqual(graph.executionBatches,[[["architecture"],["A","B"],["C"]]]);
  const circular = fixture(t,zed("[ITEM]"),{A:zed("Left == Right"),B:zed("Right == Left")});
  assert.equal(compileSpecifications(circular).error.code,"DECLARATION_ORDER_CYCLE");
});

test("graph requires the current compilation and rejects escaping imports", (t) => {
  const root = fixture(t,zed("[ITEM]"),{A:schema("UsesItem","item : ITEM")});
  assert.equal(generateDependencyGraph(root).error.code,"STALE_COMPILATION");
  assert.equal(compileSpecifications(root).ok,true);
  const file = path.join(root,"modules/A/A.tex");
  fs.appendFileSync(file,"% changed source\n");
  assert.equal(generateDependencyGraph(root).error.code,"STALE_COMPILATION");
  fs.appendFileSync(file,"\\input{../../../unrelated.tex}\n");
  assert.throws(() => analyzeSources(root),/Expected a unique other CS component/);
});

function debugFixture(t) {
  const root = fixture(t, zed("[AMOUNT]"), {
    Ledger: schema("Ledger", "amount : AMOUNT"),
    Wallet: schema("RejectWithdrawal", "Ledger"),
    API: schema("API", "RejectWithdrawal"),
    Client: schema("Client", "API")
  });
  const folder = path.join(root, "requirements");
  const requirements = path.join(folder, "original.md");
  const debugFolder = path.join(folder, "diagnosis");
  const debugging = path.join(debugFolder, "debugging.json");
  const output = path.join(debugFolder, "debugging_list.json");
  const manifest = path.join(root, "modules", "traceability.json");
  fs.mkdirSync(debugFolder, { recursive: true });
  fs.writeFileSync(path.join(debugFolder, "debug.md"), "- An overdraft can succeed.\n");
  const template = fs.readFileSync(path.join(__dirname, "../descriptions/REQUIREMENTS_WORKSPACE.md"), "utf8");
  fs.writeFileSync(requirements, template
    .replace("cs_output_directory: ./CS", 'cs_output_directory: ".."')
    .replace("| R-001 | User | State an explicit requirement. |",
      "| R-001 | User | Reject overdrafts. |\n| R-002 | User | Preserve the balance on rejection. |"));
  assert.equal(compileSpecifications(root).ok, true);
  assert.equal(generateDependencyGraph(root).ok, true);

  const relation = (id, description, schemas) => ({ id, description, schemas, justification: "Test trace." });
  const r1 = relation("R-001", "Reject overdrafts.", ["RejectWithdrawal"]);
  const r2 = relation("R-002", "Preserve the balance on rejection.", []);
  const traceability = {
    schemaVersion: "1.0",
    modules: Object.entries({ Ledger: [r2], Wallet: [r1, r2], API: [{ ...r1, schemas: ["API"] }], Client: [] })
      .map(([id, linked]) => ({ id, md: `modules/${id}/${id}.md`, tex: `modules/${id}/${id}.tex`, requirements: linked }))
  };
  const input = {
    schemaVersion: "1.0",
    observations: [{
      id: "ERR-001", observed: "An overdraft can succeed.", expected: "The overdraft is rejected.",
      moduleIds: ["Wallet"], ambiguities: []
    }, {
      id: "ERR-002", observed: "Intermittent unexpected response.", expected: null,
      moduleIds: [], ambiguities: ["Missing request and expected response."]
    }]
  };
  const writeJson = (file, data) => fs.writeFileSync(file, JSON.stringify(data));
  writeJson(manifest, traceability);
  writeJson(debugging, input);
  const cli = (...args) => invokeCli(root, ...args);
  const run = (route = folder) => cli("--debug", debugging, "--workspace", route);
  return { root, folder, requirements, debugFolder, debugging, output, manifest, traceability, input, writeJson, cli, run };
}

test("debug retrieves many-to-many traceability, both graph directions, and unlocated cases", (t) => {
  const f = debugFixture(t);
  const result = f.run();
  assert.equal(result.status, 0, result.stdout);
  const report = JSON.parse(result.stdout);
  assert.equal(report.status, "context_ready");
  assert.equal(report.output, f.output);
  assert.deepEqual(report, JSON.parse(fs.readFileSync(f.output, "utf8")));
  const [located, unlocated] = report.observations;
  assert.equal(located.localization, "located");
  assert.deepEqual(located.directModules.map(({ id }) => id), ["Wallet"]);
  assert.deepEqual(located.prerequisites.map(({ id }) => id), ["Ledger", "architecture"]);
  assert.deepEqual(located.dependents.map(({ id }) => id), ["API", "Client"]);
  const [wallet] = located.directModules;
  const [r1, r2] = wallet.requirements;
  assert.equal(wallet.tex, path.join(f.root, "modules", "Wallet", "Wallet.tex"));
  assert.equal(wallet.md, path.join(f.root, "modules", "Wallet", "Wallet.md"));
  assert.deepEqual(r1, {
    id: "R-001", origin: "User", description: "Reject overdrafts.", schemas: ["RejectWithdrawal"],
    justification: "Test trace."
  });
  assert.equal(r2.id, located.prerequisites[0].requirements[0].id);
  assert.equal(r1.id, located.dependents[0].requirements[0].id);
  assert.equal(unlocated.localization, "unlocated");
  assert.deepEqual(unlocated.directModules, []);
  assert.deepEqual(unlocated.prerequisites, []);
  assert.deepEqual(unlocated.dependents, []);
  assert.equal(f.run(f.requirements).stdout, result.stdout);
});

test("debug preserves original inputs, baseline and existing candidate edits", (t) => {
  const f = debugFixture(t);
  const files = [
    f.requirements, f.manifest, ...["compilation.tex", "graph.json", "modules/Wallet/Wallet.tex",
      "modules/Wallet/Wallet.md"].map((file) => path.join(f.root, file))
  ];
  const originals = files.map((file) => fs.readFileSync(file));
  const first = f.run();
  assert.equal(first.status, 0, first.stdout);
  const report = JSON.parse(first.stdout);
  for (const entry of Object.values(report.baseline)) {
    assert.deepEqual(fs.readFileSync(entry.copy), fs.readFileSync(entry.original));
    assert.equal(entry.sha256, createHash("sha256").update(fs.readFileSync(entry.copy)).digest("hex"));
  }
  for (const candidate of Object.values(report.candidate)) fs.appendFileSync(candidate, "\nExperimental edit");
  assert.equal(f.run().stdout, first.stdout);
  for (const candidate of Object.values(report.candidate)) assert.match(fs.readFileSync(candidate, "utf8"), /Experimental edit$/);
  assert.deepEqual(files.map((file) => fs.readFileSync(file)), originals);
  fs.appendFileSync(files[5], "\nRevised technical scope");
  assert.match(JSON.parse(f.run().stdout).error, /Original CS sources/);
  fs.writeFileSync(files[5], originals[5]);
  fs.appendFileSync(f.requirements, "\n");
  const changed = f.run();
  assert.equal(changed.status, 1);
  assert.match(JSON.parse(changed.stdout).error, /Original workspace changed/);
  assert.deepEqual(JSON.parse(fs.readFileSync(f.output, "utf8")), report);
  assert.deepEqual(fs.readFileSync(report.baseline.requirements.copy), originals[0]);
});

test("debug reports invalid inputs without writing a context", (t) => {
  const f = debugFixture(t);
  const error = (run, message) => {
    assert.equal(run.status, 1, run.stdout);
    assert.match(JSON.parse(run.stdout).error, message);
    assert.equal(fs.existsSync(f.output), false);
    assert.equal(fs.existsSync(path.join(f.debugFolder, "baseline")), false);
  };
  error(f.cli("--debug", f.debugging), /--workspace/);
  fs.writeFileSync(f.debugging, "{");
  error(f.run(), /Invalid JSON/);
  f.input.observations[0].moduleIds = ["Unknown"];
  f.writeJson(f.debugging, f.input);
  error(f.run(), /Unknown module Unknown in ERR-001/);
  f.input.observations[0].moduleIds = ["Wallet"];
  f.input.observations[1].ambiguities = [];
  f.writeJson(f.debugging, f.input);
  error(f.run(), /must explain missing/);
  f.input.observations[1].ambiguities = ["Need an example."];
  f.writeJson(f.debugging, f.input);
  f.traceability.modules[1].requirements[0].id = "R-404";
  f.writeJson(f.manifest, f.traceability);
  error(f.run(), /Unknown requirement R-404/);
  f.traceability.modules[1].requirements[0].id = "R-001";
  f.traceability.modules[1].requirements[0].schemas = ["Unknown"];
  f.writeJson(f.manifest, f.traceability);
  error(f.run(), /Invalid or stale traceability/);
  fs.writeFileSync(f.manifest, "{");
  error(f.run(), /Invalid JSON/);
  fs.unlinkSync(f.manifest);
  error(f.run(), /Expected a regular file: .*traceability.json/);
  fs.unlinkSync(path.join(f.root, "graph.json"));
  error(f.run(), /Expected a regular file: .*graph.json/);
  fs.unlinkSync(path.join(f.root, "compilation.tex"));
  error(f.run(), /Expected a regular file: .*compilation.tex/);
  error(f.run(path.join(f.folder, "missing.md")), /Expected a requirements Markdown file/);
});

test("publishing traceability preserves the compiler, graph and existing HakuCs commands", (t) => {
  const f = debugFixture(t);
  const compiled = path.join(f.root, "compilation.tex");
  const future = new Date(fs.statSync(compiled).mtimeMs + 2000);
  fs.utimesSync(path.join(f.root, "modules"), future, future);
  assert.match(f.cli("--help").stdout, /--debug/);
  const handoff = f.cli("-run", f.requirements);
  assert.equal(handoff.status, 2, handoff.stdout);
  assert.equal(JSON.parse(handoff.stdout).handoff.expected_artifacts.traceability, f.manifest);
  const found = f.cli("-getCompile", f.requirements);
  assert.equal(found.status, 0, found.stderr);
  assert.equal(found.stdout, compiled + "\n");
  const graph = fs.readFileSync(path.join(f.root, "graph.json"));
  assert.equal(generateDependencyGraph(f.root).ok, true);
  assert.deepEqual(fs.readFileSync(path.join(f.root, "graph.json")), graph);
});

function publishFixture(t) {
  const f = debugFixture(t);
  const homeFuzz = path.join(os.homedir(), ".local", "bin", "fuzz");
  if (!process.env.HAKU_FUZZ && !fs.existsSync(homeFuzz) &&
      spawnSync("fuzz", ["-h"], { stdio: "ignore" }).error) {
    const fakeFuzz = path.join(f.root, "test-fuzz");
    fs.writeFileSync(fakeFuzz, "#!/bin/sh\ntest -f \"$1\"\n", { mode: 0o700 });
    process.env.HAKU_FUZZ = fakeFuzz;
    t.after(() => delete process.env.HAKU_FUZZ);
  }
  const pending = path.join(f.root, "pending_changes.json");
  const wallet = path.join(f.root, "modules/Wallet/Wallet.tex");
  const walletMd = path.join(f.root, "modules/Wallet/Wallet.md");
  const graph = path.join(f.root, "graph.json");
  const compiled = path.join(f.root, "compilation.tex");

  function session(directory, edit) {
    fs.mkdirSync(directory, { recursive: true });
    const report = path.join(directory, "debugging.json");
    f.writeJson(report, f.input);
    const debug = f.cli("--debug", report, "--workspace", f.requirements);
    assert.equal(debug.status, 0, debug.stdout);
    const { candidate } = JSON.parse(debug.stdout);
    const cases = path.join(directory, "cases");
    fs.mkdirSync(cases);
    const recordFile = path.join(cases, "ERR-001.json");
    const record = { id: "ERR-001", status: "candidate_verified",
      changes: edit(candidate) };
    function approve() {
      record.review = { status: "approved",
        candidateSha256: Object.fromEntries(Object.entries(candidate).map(([key, file]) => [
          key, createHash("sha256").update(fs.readFileSync(file)).digest("hex")
        ])),
        changesSha256: createHash("sha256").update(JSON.stringify(record.changes)).digest("hex")
      };
      f.writeJson(recordFile, record);
    }
    approve();
    return { directory, candidate, record, recordFile, approve,
      run: (destination = f.root) => f.cli("--publish", directory, "--workspace", destination) };
  }

  const first = session(f.debugFolder, (candidate) => {
    const tex = fs.readFileSync(candidate.compilation, "utf8");
    fs.writeFileSync(candidate.compilation, tex.replace(schema("RejectWithdrawal", "Ledger"),
      schema("RejectWithdrawal", "Ledger\n\\where\namount = amount")));
    const md = fs.readFileSync(candidate.requirements, "utf8");
    fs.writeFileSync(candidate.requirements, md.replace("Reject overdrafts.", "Reject requests that exceed the balance."));
    return [{
      module: "Wallet", description: "Clarify the withdrawal rule.", schemas: { modified: ["RejectWithdrawal"] },
      requirements: { modified: ["R-001"] }, technical: { before: "# Wallet\n", after: "# Wallet\n\nClarified scope.\n" }
    }, {
      module: "API", description: "Record the changed rule exposed by the API.",
      requirements: { modified: ["R-001"] }
    }];
  });
  return { ...f, first, session, pending, wallet, walletMd, graph, compiled };
}

test("publish applies approved changes, preserves unrelated files and deduplicates a retry", (t) => {
  const f = publishFixture(t);
  const unchanged = [f.graph, path.join(f.root, "modules/Ledger/Ledger.tex"),
    path.join(f.root, "modules/API/API.md"), path.join(f.root, "modules/API/API.tex"), f.first.recordFile,
    f.first.candidate.compilation, path.join(f.debugFolder, "baseline/compilation.tex")];
  const before = unchanged.map((file) => fs.readFileSync(file));
  const run = f.first.run();
  assert.equal(run.status, 0, run.stdout || run.stderr);
  const result = JSON.parse(run.stdout);
  assert.equal(result.status, "published");
  assert.equal(result.validation.fuzz, "passed");
  assert.equal(result.validation.graph, "unchanged");
  assert.deepEqual(result.cases, ["ERR-001"]);
  assert.deepEqual(result.requirements.modified, ["R-001"]);
  assert.match(fs.readFileSync(f.wallet, "utf8"), /amount = amount/);
  assert.match(fs.readFileSync(f.walletMd, "utf8"), /Clarified scope/);
  assert.match(fs.readFileSync(f.requirements, "utf8"), /Reject requests that exceed the balance/);
  assert.equal(f.cli("-getCompile", f.requirements).status, 0);
  assert.deepEqual(unchanged.map((file) => fs.readFileSync(file)), before);
  const saved = fs.readFileSync(f.pending);
  const records = JSON.parse(saved).changes;
  assert.deepEqual(records.map(({ module, status }) => [module, status]), [["Wallet", "pending"], ["API", "pending"]]);
  assert.deepEqual(records[0].schemas.modified, ["RejectWithdrawal"]);
  assert.equal(JSON.parse(f.first.run(f.folder).stdout).status, "already_published");
  assert.deepEqual(fs.readFileSync(f.pending), saved);
});

test("publish appends later corrections and adds and removes exactly the approved schemas", (t) => {
  const f = publishFixture(t);
  const first = f.first.run();
  assert.equal(first.status, 0, first.stdout || first.stderr);
  const prior = JSON.parse(fs.readFileSync(f.pending, "utf8")).changes;
  const second = f.session(path.join(f.folder, "second"), (candidate) => {
    const tex = fs.readFileSync(candidate.compilation, "utf8");
    fs.writeFileSync(candidate.compilation, tex.replace("\\end{document}",
      schema("InspectLedger", "Ledger") + "\\end{document}"));
    const md = fs.readFileSync(candidate.requirements, "utf8");
    fs.writeFileSync(candidate.requirements, md.replace("\n\n## Technical Specifications",
      "\n| R-003 | User | Inspect the ledger. |\n\n## Technical Specifications"));
    return [{ module: "Wallet", description: "Expose the ledger inspection schema.",
      schemas: { added: ["InspectLedger"] }, requirements: { added: ["R-003"] },
      traceability: [{ id: "R-003", schemas: ["InspectLedger"], justification: "Models balance inspection." }] }];
  });
  const added = second.run();
  assert.equal(added.status, 0, added.stdout || added.stderr);
  assert.equal(JSON.parse(added.stdout).validation.graph, "updated");
  assert.match(fs.readFileSync(f.wallet, "utf8"), /InspectLedger/);
  assert.match(fs.readFileSync(f.manifest, "utf8"), /R-003/);
  const afterAddition = JSON.parse(fs.readFileSync(f.pending, "utf8")).changes;
  assert.deepEqual(afterAddition.slice(0, prior.length), prior);
  const third = f.session(path.join(f.folder, "third"), (candidate) => {
    const tex = fs.readFileSync(candidate.compilation, "utf8");
    fs.writeFileSync(candidate.compilation, tex.replace(schema("InspectLedger", "Ledger"), ""));
    const md = fs.readFileSync(candidate.requirements, "utf8");
    fs.writeFileSync(candidate.requirements, md.replace("| R-003 | User | Inspect the ledger. |\n", ""));
    return [{ module: "Wallet", description: "Withdraw ledger inspection.",
      schemas: { removed: ["InspectLedger"] }, requirements: { removed: ["R-003"] } }];
  });
  const removed = third.run();
  assert.equal(removed.status, 0, removed.stdout || removed.stderr);
  assert.doesNotMatch(fs.readFileSync(f.wallet, "utf8"), /InspectLedger/);
  assert.doesNotMatch(fs.readFileSync(f.manifest, "utf8"), /R-003/);
  const afterRemoval = JSON.parse(fs.readFileSync(f.pending, "utf8")).changes;
  assert.deepEqual(afterRemoval.slice(0, afterAddition.length), afterAddition);
  assert.deepEqual(afterRemoval.at(-1).schemas.removed, ["InspectLedger"]);
});

test("publish rejects missing approval, ambiguous targets, diagnostic schemas and conflicts", (t) => {
  const f = publishFixture(t);
  function expectError(run, message) {
    assert.equal(run.status, 1, run.stdout || run.stderr);
    assert.match(JSON.parse(run.stdout).error, message);
    assert.equal(fs.existsSync(f.pending), false);
  }
  expectError(f.first.run(f.debugFolder), /does not match/);
  const source = fs.readFileSync(f.first.candidate.compilation);
  fs.appendFileSync(f.first.candidate.compilation, "\n");
  expectError(f.first.run(), /approved bytes changed/);
  fs.writeFileSync(f.first.candidate.compilation, source);
  f.first.record.changes[0].module = "Ledger";
  f.first.approve();
  expectError(f.first.run(), /belongs to Wallet/);
  f.first.record.changes[0].module = "Wallet";
  f.first.record.changes[0].schemas.added = ["DiagnosticOnly"];
  const diagnostic = schema("DiagnosticOnly", "Ledger");
  fs.writeFileSync(path.join(f.debugFolder, "cases/ERR-001.tex"), diagnostic);
  fs.writeFileSync(f.first.candidate.compilation, source.toString().replace("\\end{document}", diagnostic + "\\end{document}"));
  f.first.approve();
  expectError(f.first.run(), /diagnostic schema/);
  fs.writeFileSync(f.first.candidate.compilation, source);
  delete f.first.record.changes[0].schemas.added;
  f.first.approve();
  fs.appendFileSync(f.walletMd, "\nAn external edit.\n");
  expectError(f.first.run(), /Destination changed since the debug baseline/);
});

test("publish restores already written files after an I/O failure and allows retry", (t) => {
  const f = publishFixture(t);
  const { publishCorrections } = require("./publish_corrections");
  const files = [f.wallet, f.walletMd, f.requirements, f.manifest, f.compiled];
  const original = files.map((file) => fs.readFileSync(file));
  const rename = fs.renameSync;
  let updates = 0;
  const mock = t.mock.method(fs, "renameSync", (source, target) => {
    if (path.basename(source) === "next") {
      updates++;
      if (target === f.pending) throw new Error("simulated final rename failure");
    }
    return rename(source, target);
  });
  assert.throws(() => publishCorrections(f.debugFolder, f.root), /simulated final rename failure/);
  mock.mock.restore();
  assert.ok(updates > 1);
  assert.deepEqual(files.map((file) => fs.readFileSync(file)), original);
  assert.equal(fs.existsSync(f.pending), false);
  const retried = f.first.run();
  assert.equal(retried.status, 0, retried.stdout || retried.stderr);
});

test("publish surfaces a formal validation error before writing destination files", (t) => {
  const f = publishFixture(t);
  const original = fs.readFileSync(f.compiled);
  const validator = path.join(f.root, "rejecting-fuzz");
  fs.writeFileSync(validator, "#!/bin/sh\nprintf '%s\\n' 'Synthetic Fuzz type error' >&2\nexit 1\n", { mode: 0o700 });
  const previous = process.env.HAKU_FUZZ;
  process.env.HAKU_FUZZ = validator;
  try {
    const result = f.first.run();
    assert.equal(result.status, 1, result.stdout);
    assert.match(JSON.parse(result.stdout).error, /Fuzz validation failed .*Synthetic Fuzz type error/);
    assert.deepEqual(fs.readFileSync(f.compiled), original);
    assert.equal(fs.existsSync(f.pending), false);
  } finally {
    if (previous === undefined) delete process.env.HAKU_FUZZ;
    else process.env.HAKU_FUZZ = previous;
  }
});
