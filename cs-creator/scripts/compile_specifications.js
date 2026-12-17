const { analyzeSources, runCli, writeDerived } = require("./specification_sources");

function compile(model) {
  if (model.unresolved.length || model.ambiguous.length) {
    return { ok: false, error: { code: "INVALID_REFERENCES" },
      unresolvedReferences: model.unresolved, ambiguousReferences: model.ambiguous };
  }
  const pending = new Set(model.units);
  const ordered = [];
  while (pending.size) {
    const next = model.units.find((unit) => pending.has(unit) &&
      [...unit.dependencies].every((dependency) => !pending.has(dependency)));
    if (!next) {
      return { ok: false, error: { code: "DECLARATION_ORDER_CYCLE",
        blocked: [...pending].map((unit) => ({ ...unit.at, symbols: unit.symbols.map((symbol) => symbol.name) })) } };
    }
    pending.delete(next);
    ordered.push(next);
  }
  const lines = ["\\documentclass{article}", "\\usepackage{fuzz}", "\\begin{document}"];
  const mapping = [];
  for (const { comments, imports } of model.sources) {
    for (const { at, text } of comments) lines.push("% source: " + at.file + ":" + at.line, text);
    for (const { at, requested } of imports) lines.push("% source: " + at.file + ":" + at.line + " resolved import " + requested);
  }
  for (const { component, at, source } of ordered) {
    lines.push("% source: " + at.file + ":" + at.line + " component: " + component.id);
    const body = source.split("\n");
    mapping.push({ component: component.id, file: at.file, sourceLine: at.line,
      compilationStart: lines.length + 1, compilationEnd: lines.length + body.length });
    lines.push(...body,"");
  }
  lines.push("\\end{document}","");
  return {ok:true, document:lines.join("\n"), mapping};
}

function compileSpecifications(root) {
  const {ok, document, ...result} = compile(analyzeSources(root));
  if (!ok) return {ok,...result};
  return {ok,output:writeDerived(root,"compilation.tex",document),...result};
}

if (require.main === module) runCli(compileSpecifications);
module.exports = {compile, compileSpecifications};
