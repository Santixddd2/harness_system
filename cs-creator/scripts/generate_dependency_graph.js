const fs = require("node:fs");
const path = require("node:path");
const {analyzeSources, byId, fail, runCli, writeDerived} = require("./specification_sources");
const {compile} = require("./compile_specifications");

const componentOrder = (a,b) => a === b ? 0 : a === "architecture" ? -1 : b === "architecture" ? 1 : byId(a,b);

function rulesFor(model, ids) {
  const rules = { mode:"open", cycles:"deny", allow:new Set(), deny:new Set(), interactions:[] };
  const declared = new Set();
  for (const source of model.sources) {
    for (const {at,text} of source.comments) {
      const command = /^\s*%\s*cs:\s*(.*?)\s*$/.exec(text)?.[1];
      if (command === undefined) continue;
      const setting = /^(policy|cycles)\s+(open|allowlisted|allow|deny)$/.exec(command);
      const relation = /^(allow|deny|interaction)\s+([A-Za-z][A-Za-z0-9_-]*)\s*->\s*([A-Za-z][A-Za-z0-9_-]*)(?:\s+(.+))?$/.exec(command);
      if (setting && source.component.type === "architecture") {
        const [, name, value] = setting;
        if (declared.has(name) || !(name === "policy" ? ["open","allowlisted"] : ["allow","deny"]).includes(value)) {
          fail("INVALID_ARCHITECTURE_RULE","Invalid or repeated " + name,at,"architecture policy");
        }
        declared.add(name);
        rules[name === "policy" ? "mode" : "cycles"] = value;
        continue;
      }
      if (relation) {
        const [, kind, from, to, description] = relation;
        if (from !== to && ids.has(from) && ids.has(to)) {
          if (kind === "interaction" && description && (source.component.id === from || source.component.type === "architecture")) {
            rules.interactions.push({source:from,target:to,description,location:at});
            continue;
          }
          if (kind !== "interaction" && !description && source.component.type === "architecture") {
            rules[kind].add(from + " -> " + to);
            continue;
          }
        }
      }
      fail("INVALID_ARCHITECTURE_RULE","Unsupported or misplaced CS directive: " + command,at,"architecture policy");
    }
  }
  return rules;
}

function cyclesIn(dependencies) {
  let next = 0;
  const indices = new Map(), low = new Map(), stack = [], active = new Set(), cycles = [];
  function visit(id) {
    indices.set(id,next);
    low.set(id,next++);
    stack.push(id);
    active.add(id);
    for (const dependency of dependencies.get(id)) {
      if (!indices.has(dependency)) {
        visit(dependency);
        low.set(id,Math.min(low.get(id),low.get(dependency)));
      } else if (active.has(dependency)) {
        low.set(id,Math.min(low.get(id),indices.get(dependency)));
      }
    }
    if (indices.get(id) !== low.get(id)) return;
    const members = [];
    do {
      members.push(stack.pop());
      active.delete(members.at(-1));
    } while (members.at(-1) !== id);
    if (members.length > 1) cycles.push(members.sort(componentOrder));
  }
  for (const id of dependencies.keys()) if (!indices.has(id)) visit(id);
  return cycles.sort((a,b) => componentOrder(a[0],b[0]));
}

function schedule(dependencies, cycles) {
  const cycleOf = new Map(cycles.flatMap((members) => members.map((id) => [id,members[0]])));
  const groupOf = (id) => cycleOf.get(id) ?? id;
  const groups = new Map(), waiting = new Map();
  for (const id of dependencies.keys()) {
    const group = groupOf(id);
    if (!groups.has(group)) {
      groups.set(group,[]);
      waiting.set(group,new Set());
    }
    groups.get(group).push(id);
    for (const dependency of dependencies.get(id)) {
      if (groupOf(dependency) !== group) waiting.get(group).add(groupOf(dependency));
    }
  }
  const batches = [];
  while (waiting.size) {
    const ready = [...waiting.keys()].filter((id) => !waiting.get(id).size).sort(componentOrder);
    batches.push(ready.map((id) => groups.get(id).sort(componentOrder)));
    for (const id of ready) waiting.delete(id);
    for (const set of waiting.values()) for (const id of ready) set.delete(id);
  }
  return batches;
}

function buildGraph(model) {
  const nodes = model.sources.map(({component,units}) => ({
    ...component, symbols:units.flatMap((unit) => unit.symbols.map(({name,kind,token}) =>
      ({name,kind,line:token.line,column:token.column}))).sort((a,b) => byId(a.name,b.name))
  }));
  const dependencies = new Map(nodes.map(({id}) => [id,new Set()]));
  const rules = rulesFor(model,new Set(dependencies.keys()));
  const architecturalViolations = [];
  for (const edge of model.edges) {
    const {source,target} = edge;
    dependencies.get(source).add(target);
    const key = source + " -> " + target;
    if (rules.deny.has(key) || (rules.mode === "allowlisted" && !rules.allow.has(key))) {
      architecturalViolations.push({...edge,code:rules.deny.has(key) ? "FORBIDDEN_DEPENDENCY" : "UNLISTED_DEPENDENCY"});
    }
  }
  const cycles = cyclesIn(dependencies);
  if (rules.cycles === "deny") {
    for (const components of cycles) architecturalViolations.push({code:"FORBIDDEN_CYCLE",components});
  }
  const ok = !model.unresolved.length && !model.ambiguous.length && !architecturalViolations.length;
  const batches = ok ? schedule(dependencies,cycles) : [];
  return {
    schemaVersion:"1.0", nodes, edges:model.edges, interactions:rules.interactions,
    architecturePolicy: { mode:rules.mode, cycles:rules.cycles,
      allow:[...rules.allow].sort(byId), deny:[...rules.deny].sort(byId) },
    unresolvedReferences:model.unresolved, ambiguousReferences:model.ambiguous, cycles, architecturalViolations,
    executionOrder:ok && !cycles.length ? batches.flat(2) : null,
    executionGroups:ok && !cycles.length ? batches.flatMap((batch) => [batch.flat()]) : [],
    executionBatches:ok && cycles.length ? batches : []
  };
}

function generateDependencyGraph(root) {
  const model = analyzeSources(root);
  const graph = buildGraph(model);
  if (graph.executionOrder === null && !graph.executionBatches.length) {
    return {ok:false,error:{code:"INVALID_DEPENDENCY_GRAPH"},graph};
  }
  const current = compile(model);
  const compilation = path.join(root,"compilation.tex");
  if (!current.ok || !fs.existsSync(compilation) || !fs.lstatSync(compilation).isFile() ||
      !fs.readFileSync(compilation).equals(Buffer.from(current.document,"utf8"))) {
    return {ok:false,error:{code:"STALE_COMPILATION",message:"Compile and formally analyze the current source artifacts before generating the graph"}};
  }
  return {ok:true,output:writeDerived(root,"graph.json",JSON.stringify(graph,null,2) + "\n")};
}

if (require.main === module) runCli(generateDependencyGraph);
module.exports = {buildGraph, generateDependencyGraph};
