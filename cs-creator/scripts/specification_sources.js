const fs = require("node:fs");
const path = require("node:path");

const builtins = new Set("dom ran id first second head last tail front rev succ min max div mod abs squash disjoint partition true false".split(" "));
const commands = new Set(("nat num power finset seq iseq emptyset in notin subseteq subset cup cap bigcup bigcap " +
  "setminus times cross rel fun pfun ffun finj inj pinj surj psurj bij mapsto comp circ oplus dres rres ndres nrres " +
  "inv plus star limg rimg ldata rdata langle rangle leq geq neq land lor lnot implies iff forall exists spot " +
  "lambda theta Delta Xi pre where also IF THEN ELSE mid prime div mod").split(" "));
const open = new Map([["(", ")"], ["[", "]"], ["\\{", "\\}"], ["{", "}"],
  ["\\langle", "\\rangle"], ["\\limg", "\\rimg"], ["\\ldata", "\\rdata"]]);
const close = new Set(open.values());
const binder = new Set(["\\forall", "\\exists", "\\lambda"]);
const spot = new Set(["@", "\\spot"]);
const byId = (a, b) => a === b ? 0 : a < b ? -1 : 1;
const nameOf = (token) => token.value.replace(/['?!]+$/, "");
const isName = (token) => /^[A-Za-z][A-Za-z0-9_]*['?!]*$/.test(token?.value ?? "");
const location = (token, declaration) => ({ file: token.file, line: token.line, column: token.column, declaration });

class SpecificationError extends Error {
  constructor(code, message, at) {
    super(message);
    this.diagnostic = { code, message, ...(at && { location: at }) };
  }
}

function fail(code, message, token, declaration) {
  throw new SpecificationError(code, message, token && location(token, declaration));
}

function regularFile(file) {
  if (!fs.existsSync(file) || !fs.lstatSync(file).isFile()) {
    fail("INVALID_SOURCE", "Expected a regular file: " + file);
  }
}

function componentsAt(root) {
  const components = [];
  function add(id, type, folder, files) {
    for (const file of files) regularFile(path.join(root, folder, file));
    const tex = files.filter((file) => file.endsWith(".tex") && file !== "compilation.tex");
    const md = files.filter((file) => file.endsWith(".md"));
    if (tex.length !== 1 || md.length !== 1 || tex[0] !== id + ".tex" || md[0] !== id + ".md") {
      fail("INVALID_PAIR", folder + " must contain exactly one matching Markdown and TeX pair");
    }
    components.push({ id, type, md: folder + "/" + md[0], tex: folder + "/" + tex[0] });
  }
  function entries(folder) {
    const directory = path.join(root, folder);
    if (!fs.existsSync(directory) || !fs.lstatSync(directory).isDirectory()) {
      fail("INVALID_SOURCE", "Expected a directory: " + folder);
    }
    return fs.readdirSync(directory, { withFileTypes: true }).sort((a,b) => byId(a.name,b.name));
  }
  const sourceFiles = (folder) => entries(folder)
    .filter((entry) => /\.(md|tex)$/.test(entry.name) && entry.name !== "compilation.tex")
    .map((entry) => entry.name);
  add("architecture", "architecture", "architecture", sourceFiles("architecture"));
  for (const entry of entries("modules")) {
    if (entry.name === "traceability.json" && entry.isFile()) continue;
    if (!entry.isDirectory() || !/^[A-Za-z][A-Za-z0-9_-]*$/.test(entry.name) || entry.name === "architecture") {
      fail("INVALID_COMPONENT", "Invalid module entry: " + entry.name);
    }
    const folder = "modules/" + entry.name;
    add(entry.name, "module", folder, sourceFiles(folder));
  }
  return components;
}

function tokenize(lines, file, start) {
  const tokens = [];
  const pattern = /[ \t]+|%.*|[A-Za-z](?:[A-Za-z0-9]|\\_)*['?!]*|[0-9]+|::=|==|\\\\|\\[A-Za-z]+|\\[{}#~ ,;!:]|[()[\]{},;:.@|+*/=<>~&-]|./gy;
  lines.forEach((line, index) => {
    pattern.lastIndex = 0;
    for (const match of line.matchAll(pattern)) {
      const raw = match[0];
      if (/^[ \t%]/.test(raw) || /^\\[~ ,;!:]$/.test(raw) || raw === "~" || raw === "&") continue;
      const token = { value: raw.replace(/\\_/g, "_"), file, line: start + index, column: match.index + 1 };
      if (raw.startsWith("\\") ? !commands.has(raw.slice(1)) && !["\\\\", "\\{", "\\}", "\\#"].includes(raw)
          : !/^(?:[A-Za-z0-9]|[()[\]{},;:.@|+*/=<>-])/.test(raw)) {
        fail("UNSUPPORTED_TOKEN", "Unsupported Z token " + raw, token);
      }
      tokens.push(token);
    }
  });
  return tokens;
}

function topIndices(tokens, wanted) {
  const stack = [];
  const found = [];
  tokens.forEach((token, index) => {
    if (!stack.length && wanted.has(token.value)) found.push(index);
    if (open.has(token.value)) stack.push(open.get(token.value));
    else if (close.has(token.value) && stack.pop() !== token.value) fail("UNBALANCED", "Unbalanced delimiter", token);
  });
  if (stack.length) fail("UNBALANCED", "Unclosed delimiter", tokens.at(-1));
  return found;
}

function split(tokens, ...separators) {
  let start = 0;
  return [...topIndices(tokens, new Set(separators)), tokens.length].map((end) => {
    const row = tokens.slice(start, end);
    start = end + 1;
    return row;
  }).filter((row) => row.length);
}

function names(tokens) {
  if (!tokens.length || tokens.length % 2 === 0 || tokens.some((t,i) => i % 2 ? t.value !== "," : !isName(t))) {
    fail("UNSUPPORTED_DECLARATION", "Expected a comma-separated list of names", tokens[0]);
  }
  return tokens.filter((_,i) => i % 2 === 0);
}

function declaration(row) {
  const [colon] = topIndices(row, new Set([":"]));
  if (colon === undefined) return null;
  if (colon === row.length - 1) fail("INVALID_DECLARATION", "Declaration is missing a type", row[colon]);
  return { names: names(row.slice(0, colon)), expression: row.slice(colon + 1) };
}

function readSource(root, component) {
  return parseSource(fs.readFileSync(path.join(root, component.tex), "utf8"), component);
}

function parseSource(markdown, component) {
  const lines = markdown.replace(/\r\n?/g,"\n").split("\n");
  const units = [], imports = [], comments = [];
  for (let i = 0; i < lines.length; i++) {
    const text = lines[i].split("%")[0].trim();
    const at = { file: component.tex, line: i + 1, column: Math.max(0, lines[i].indexOf(text)) + 1 };
    const begin = /^\\begin\{(schema|axdef|zed)\}(?:\{([A-Za-z][A-Za-z0-9]*)\})?$/.exec(text);
    if (begin) {
      const [, environment, schema] = begin;
      if ((environment === "schema") !== Boolean(schema)) fail("INVALID_ENVIRONMENT", "Invalid Z environment header", at);
      const start = i++;
      while (i < lines.length && lines[i].split("%")[0].trim() !== "\\end{" + environment + "}") i++;
      if (i === lines.length) fail("INVALID_ENVIRONMENT", "Unclosed " + environment, at);
      const tokens = tokenize(lines.slice(start + 1,i), component.tex, start + 2);
      topIndices(tokens,new Set());
      const schemaAt = schema ? { ...at, column: at.column + text.lastIndexOf("{" + schema + "}") + 1 } : null;
      units.push({ component, environment, schema, schemaAt, at, tokens, source: lines.slice(start,i + 1).join("\n"),
        symbols: [], locals: [], declarations: [], inclusions: [], expressions: [], dependencies: new Set() });
    } else if (/^\\(?:input|include)\b/.test(text)) {
      const match = /^\\(input|include)\{([A-Za-z0-9_./-]+)\}$/.exec(text);
      if (!match) fail("UNSUPPORTED_IMPORT", "Use a standalone literal component pathname", at);
      imports.push({ from: component, requested: match[2], at });
    } else if (!text) {
      if (lines[i].trimStart().startsWith("%")) comments.push({ at, text: lines[i] });
    } else if (!/^\\(?:documentclass\{article\}|usepackage\{(?:fuzz|zed)\}|begin\{document\}|end\{document\})$/.test(text)) {
      fail("UNSUPPORTED_LATEX", "Unsupported content outside a Z environment: " + text, at);
    }
  }
  if (!units.length) fail("EMPTY_SPECIFICATION", "No Z paragraphs found", { file: component.tex, line: 1, column: 1 });
  return { component, units, imports, comments };
}

function indexUnit(unit, index) {
  const declare = (token, kind, expression = []) => {
    const name = nameOf(token);
    if (token.value !== name || builtins.has(name)) fail("UNSUPPORTED_DECLARATION", "Invalid global name: " + token.value, token);
    const symbol = { name, kind, unit, token };
    unit.symbols.push(symbol);
    if (!index.has(name)) index.set(name, []);
    index.get(name).push(symbol);
    if (expression.length) unit.expressions.push({ tokens: expression, containing: name });
  };
  if (unit.environment === "zed") {
    const paragraphs = split(unit.tokens, "\\\\", "\\also");
    if (paragraphs.length !== 1) fail("UNSUPPORTED_DECLARATION", "Use one declaration paragraph per zed environment", unit.at);
    for (const row of paragraphs) {
      if (row[0].value === "[" && row.at(-1).value === "]") {
        for (const token of names(row.slice(1,-1))) declare(token, "type");
      } else if (isName(row[0]) && row[1]?.value === "==") {
        const expression = row.slice(2);
        if (!expression.length) fail("UNSUPPORTED_DECLARATION", "Missing definition expression", row[0]);
        const first = expression.find((token) => token.value !== "(")?.value;
        declare(row[0], first === "\\lambda" ? "function" : "definition", expression);
      } else if (isName(row[0]) && row[1]?.value === "::=") {
        declare(row[0], "type");
        for (const branch of split(row.slice(2),"|")) {
          if (!isName(branch[0]) || (branch.length > 1 && (branch[1].value !== "\\ldata" || branch.at(-1).value !== "\\rdata"))) {
            fail("UNSUPPORTED_DECLARATION", "Unsupported free-type branch", branch[0]);
          }
          declare(branch[0], "constructor", branch.slice(2,-1));
        }
      } else fail("UNSUPPORTED_DECLARATION", "Expected a given set, free type or definition", row[0]);
    }
    return;
  }
  if (unit.schema) declare({ ...unit.schemaAt, value: unit.schema }, "schema");
  const separators = topIndices(unit.tokens, new Set(["\\where"]));
  if (separators.length > 1) fail("INVALID_ENVIRONMENT", "Multiple predicate sections", unit.tokens[separators[1]]);
  const boundary = separators[0] ?? unit.tokens.length;
  for (const row of split(unit.tokens.slice(0,boundary),"\\\\","\\also",";")) {
    const typed = declaration(row);
    if (typed && unit.schema) {
      unit.locals.push(...typed.names.map((token) => token.value));
      unit.declarations.push(typed);
    } else if (typed) {
      const kind = typed.expression.some((t) => /^\\(?:fun|pfun|inj|pinj|ffun|bij|surj|psurj|finj)$/.test(t.value)) ? "function"
        : typed.expression.some((t) => t.value === "\\rel") ? "relation" : "constant";
      for (const token of typed.names) declare(token, kind, typed.expression);
    } else if (unit.schema && isName(row.at(-1)) && (row.length === 1 || (row.length === 2 && ["\\Delta","\\Xi"].includes(row[0].value)))) {
      unit.inclusions.push({ token: row.at(-1), decoration: row.length === 2 ? row[0].value : "" });
    } else fail("UNSUPPORTED_DECLARATION", "Unsupported declaration or schema inclusion", row[0], unit.schema);
  }
  for (const tokens of split(unit.tokens.slice(boundary + 1),"\\\\","\\also")) {
    unit.expressions.push({ tokens, containing: unit.schema ?? unit.symbols.map((s) => s.name).join(", ") });
  }
}

function inspectExpression(tokens, locals, reference) {
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i];
    if (open.has(token.value)) {
      const stack = [open.get(token.value)];
      let end = i + 1;
      for (; stack.length; end++) {
        const value = tokens[end].value;
        if (open.has(value)) stack.push(open.get(value));
        else if (close.has(value)) stack.pop();
      }
      const body = tokens.slice(i + 1,end - 1);
      if (token.value === "\\{" && topIndices(body,new Set([":"])).length) inspectBinding(body,locals,reference,false);
      else inspectExpression(body,locals,reference);
      i = end - 1;
    } else if (binder.has(token.value)) {
      inspectBinding(tokens.slice(i + 1),locals,reference,true);
      return;
    } else if (isName(token) && !locals.has(token.value) && tokens[i - 1]?.value !== "."
        && !builtins.has(token.value)) {
      reference(token, tokens[i - 1]?.value, tokens[i + 1]);
    }
  }
}

function inspectBinding(tokens, locals, reference, requireBody) {
  const [boundary] = topIndices(tokens,new Set([...spot,"|","\\mid"]));
  const header = tokens.slice(0,boundary ?? tokens.length);
  const inner = new Set(locals);
  for (const row of split(header,";")) {
    const typed = declaration(row);
    if (!typed) fail("UNSUPPORTED_BINDER", "Bound variables require explicit type declarations", row[0]);
    inspectExpression(typed.expression, inner, reference);
    for (const token of typed.names) inner.add(token.value);
  }
  if (!header.length) fail("UNSUPPORTED_BINDER", "Missing bound declarations", tokens[0]);
  if (boundary === undefined) {
    if (requireBody) fail("UNSUPPORTED_BINDER", "Expected a quantified predicate after @", tokens[0]);
    return;
  }
  const tail = tokens.slice(boundary + 1);
  if (spot.has(tokens[boundary].value)) inspectExpression(tail,inner,reference);
  else {
    const [body] = topIndices(tail,spot);
    if (requireBody && body === undefined) fail("UNSUPPORTED_BINDER", "Expected @ after the binder guard", tokens[boundary]);
    inspectExpression(tail.slice(0,body ?? tail.length),inner,reference);
    if (body !== undefined) inspectExpression(tail.slice(body + 1),inner,reference);
  }
}

function analyzeSources(root) {
  const sources = componentsAt(root).map((component) => readSource(root,component));
  const units = sources.flatMap((source) => source.units);
  const symbols = new Map(), edges = [], unresolved = [], ambiguous = [];
  for (const unit of units) indexUnit(unit,symbols);
  for (const [name, definitions] of symbols) {
    if (definitions.length > 1) ambiguous.push({ symbol: name, declarations: definitions.map((s) => location(s.token,s.name)) });
  }

  const unique = (token) => {
    const matches = symbols.get(nameOf(token));
    return matches?.length === 1 ? matches[0] : undefined;
  };
  const schemaTerms = (symbol, seen = new Set()) => {
    if (!symbol || seen.has(symbol)) return [];
    if (symbol.kind === "schema") return [symbol];
    const expression = symbol.unit.expressions.find((e) => e.containing === symbol.name)?.tokens;
    if (symbol.kind !== "definition" || !expression?.every((t) => isName(t) || ["(",")","\\land","\\lor"].includes(t.value))) return [];
    return expression.filter(isName).flatMap((t) => schemaTerms(unique(t),new Set([...seen,symbol])));
  };
  function fields(unit, seen = new Set()) {
    if (seen.has(unit)) return [];
    const next = new Set([...seen,unit]);
    return [...unit.locals, ...unit.inclusions.flatMap(({token,decoration}) =>
      schemaTerms(unique(token)).flatMap((symbol) => fields(symbol.unit,next).flatMap((name) => {
        if (decoration && !/[?!']$/.test(name)) return [name,name + "'"];
        return token.value.endsWith("'") ? [name + "'"] : [name];
      })))];
  }

  function resolve(unit, token, kind, containing, next) {
    const symbol = unique(token);
    const name = nameOf(token);
    if (!symbol) {
      if (!symbols.has(name)) unresolved.push({ symbol: name, location: location(token,containing) });
      return;
    }
    if (token.value !== name && !schemaTerms(symbol).length) {
      unresolved.push({ symbol: token.value, location: location(token,containing) });
      return;
    }
    if (symbol.unit !== unit) unit.dependencies.add(symbol.unit);
    if (symbol.unit.component !== unit.component) {
      const functionKind = isName(next) || open.has(next?.value) || /^\d+$/.test(next?.value ?? "")
        ? "function_application" : "function_reference";
      const classification = kind ?? (schemaTerms(symbol).length ? "schema_reference" :
        {function:functionKind,type:"type_reference",relation:"relation_reference",
         constant:"constant_reference",constructor:"constructor_reference"}[symbol.kind] ?? "definition_reference");
      edges.push({ source: unit.component.id, target: symbol.unit.component.id, symbol: name,
        kind: classification, location: location(token,containing) });
    }
  }

  for (const unit of units) {
    const locals = new Set(fields(unit));
    const declared = new Set(unit.locals);
    for (const typed of unit.declarations) {
      const typeScope = new Set([...locals].filter((name) => !declared.has(name)));
      inspectExpression(typed.expression,typeScope,(t) => resolve(unit,t,undefined,unit.schema));
    }
    for (const {token,decoration} of unit.inclusions) {
      const symbol = unique(token);
      if (symbol && !schemaTerms(symbol).length) fail("INVALID_INCLUSION", "Target is not a supported schema expression", token,unit.schema);
      resolve(unit,token,decoration === "\\Delta" ? "delta_schema" : decoration === "\\Xi" ? "xi_schema" : "schema_inclusion",unit.schema);
    }
    for (const {tokens, containing} of unit.expressions) {
      inspectExpression(tokens,locals,(t,previous,next) => resolve(unit,t,
        {"\\Delta":"delta_schema","\\Xi":"xi_schema"}[previous],containing,next));
    }
  }
  for (const source of sources) {
    for (const {requested,at} of source.imports) {
      const name = requested.endsWith(".tex") ? requested : requested + ".tex";
      const normalized = new Set([path.posix.normalize(name),path.posix.join(path.posix.dirname(source.component.tex),name)]);
      const targets = sources.filter((other) => normalized.has(other.component.tex));
      if (targets.length !== 1 || targets[0] === source) fail("INVALID_IMPORT", "Expected a unique other CS component: " + requested, at);
      const target = targets[0];
      for (const unit of source.units) for (const required of target.units) unit.dependencies.add(required);
      edges.push({source:source.component.id,target:target.component.id,symbol:target.component.tex,
        kind:"latex_import",location:location(at,"import")});
    }
  }
  const order = (a,b) => byId(a.location.file,b.location.file) || a.location.line - b.location.line
    || a.location.column - b.location.column || byId(a.symbol,b.symbol);
  return {sources, units, symbols, edges:edges.sort(order), unresolved:unresolved.sort(order), ambiguous};
}

function writeDerived(root, filename, contents) {
  const target = path.join(root,filename);
  const scratch = fs.mkdtempSync(path.join(root,".cs-"));
  try {
    const staged = path.join(scratch,filename);
    fs.writeFileSync(staged,contents,{encoding:"utf8",flag:"wx"});
    fs.renameSync(staged,target);
  } finally {
    fs.rmSync(scratch,{recursive:true});
  }
  return target;
}

function runCli(action) {
  try {
    if (process.argv.length !== 3) fail("USAGE", "Usage: node " + path.basename(process.argv[1]) + " <CS-directory>");
    const result = action(path.resolve(process.argv[2]));
    console.log(JSON.stringify(result,null,2));
    if (!result.ok) process.exitCode = 1;
  } catch (error) {
    console.error(JSON.stringify({ok:false,error:error.diagnostic ?? {code:"IO_ERROR",message:error.message}},null,2));
    process.exitCode = 1;
  }
}

module.exports = {analyzeSources, byId, componentsAt, fail, parseSource, runCli, writeDerived};
