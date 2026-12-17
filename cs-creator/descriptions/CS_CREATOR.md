# CS-Creator V1

Invoke `$cs-creator` from the Harness System repository with the path to the requirements workspace. Resolve this document, the [workspace template](REQUIREMENTS_WORKSPACE.md), and the scripts relative to the Harness System repository. CS constructs formal specification artifacts for EE. Read the target repository for context when available, and write the CS artifacts to the authorized output location. Keep application implementation and CT outside this workflow.

## Command line

Install and link the command from the Harness System root.

```sh
cd cs-creator
npm install
npm link
HakuCs -run "/path/to/requirements.md"
HakuCs -getCompile "/path/to/requirements.md"
```

Both commands accept a Markdown file or a directory containing one Markdown file. They resolve `cs_output_directory` from the requirements file's directory, using `./CS` when the key is omitted. Record the chosen path in `cs_output_directory` when a run uses a different location.

`-run` validates the input structure and emits a JSON handoff with status `handoff_required` and exit code 2. A coordinating agent uses `handoff.workspace.file` to invoke `$cs-creator` or follow `handoff.workflow` with Z-Spec MCP. Use the resolved output path for a fresh run. If the location is already occupied, resolve a fresh destination with the user. The agent executes all stages below and reports the final status and actual artifact paths. The paths in `handoff.expected_artifacts` describe where results would be written. They are not evidence of creation or acceptance.

`-getCompile` prints only the absolute file path on success. It checks the existing CS source layout and reports a stale artifact if the workspace or a source is newer than the compilation, or if the module directory changed afterward. This timestamp check cannot establish byte correspondence after edits that preserve timestamps. The graph generator retains its byte-for-byte check during the agent workflow. CLI errors exit with code 1.

Use [CS Debug](DEBUG.md) to diagnose and verify experimental corrections. Use [CS Publish](PUBLISH.md) to apply the approved candidate to its original CS and record the changes for EE.

## Input and output contracts

The single Markdown workspace represents `Input_CS = (PR, De, R, T)`. Start with the problem or capability and follow it with exactly three main sections in this order: Definitions, Requirements, and Technical Specifications. Definitions have unique IDs, names, and prose descriptions. Requirements have unique IDs and distinguish user-provided requirements from unapproved proposals. Record approval before treating a proposal as a requirement. Technical Specifications contains a fenced YAML dictionary. Use applicable keys for project identity, target repository path and project status, languages and versions, frameworks, dependencies, database, architecture, module demarcation, execution environment, restrictions, and output path. Omit inapplicable keys. Resolve relative paths from the workspace directory unless the user specifies another base. Use the explicit output location if provided, otherwise resolve it from the workspace or execution context. Ask when that location or a material modeling choice cannot be determined. Use a fresh output directory for each execution, with revisions made inside that execution.

```text
CS/
  architecture/architecture.md
  architecture/architecture.tex
  modules/<id>/<id>.md
  modules/<id>/<id>.tex
  modules/traceability.json
  compilation.tex
  graph.json
  feedback.md
```

`CS = (SPEC, G)` consists of the source pairs and the graph. One primary architecture pair and one pair per identified module share identity and basename. Module IDs consist of ASCII letters, digits, hyphens, and underscores, starting with a letter. Reserve `architecture` for the primary architecture. `compilation.tex = Compile(SPEC)` is derived from the authoritative source files. `feedback.md` accompanies every execution, including those that stop before all artifacts can be produced. Preserve evidence in the report and keep tool sidecars in scratch storage.

### Semantic traceability

The modeling agent records semantic links in `modules/traceability.json` as it writes the formal specification. Include one entry per module, even when its `requirements` array is empty. An Architecture entry with the ID `architecture` is optional and uses the architecture pair paths. Each entry uses the same ID and root-relative Markdown (`md`) and Z (`tex`) paths as `graph.json`.

```json
{
  "schemaVersion": "1.0",
  "modules": [
    {
      "id": "wallet",
      "md": "modules/wallet/wallet.md",
      "tex": "modules/wallet/wallet.tex",
      "requirements": [
        {
          "id": "R-001",
          "description": "Reject withdrawals that exceed the available balance.",
          "schemas": ["RejectWithdrawal"],
          "justification": "The rejection schema guards the operation with the available balance."
        }
      ]
    }
  ]
}
```

Copy IDs and descriptions from the original workspace's `Requirements` table (`ID | Origin | Statement`). Keep the statement's inline Markdown and use literal pipes where the table escapes them. Use only requirements admitted to the model and keep proposals pending until approved. A module may link to multiple requirements and the same requirement may link to multiple modules. Record each pair once. Use names of schemas declared in the component and listed as schemas in `graph.json`. Use an empty array or omit `schemas` when the link cannot be localized to a named schema. The justification identifies the responsibility, condition or behavior the component formalizes.

Review these links against the final source pairs and graph before accepting the CS. Update the manifest when modeling changes alter a link, requirement statement or schema name. The original Markdown remains the source of truth. HakuCs uses the recorded links to retrieve context deterministically through [CS Debug](DEBUG.md).

## Workflow

1. **Analyze requirements.** Read the entire workspace and relevant repository evidence. Identify the vocabulary, approved requirements, technical constraints, demarcation, candidate modules, and architecture. Classify concerns as suspected contradiction, confirmed contradiction, ambiguity, incomplete requirement, implementation freedom, or unresolved mathematical question. Give the original IDs and relevant passages. Obtain clarification before committing to a material assumption.
2. **Construct mathematical models.** Check the applicability of relevant memory records against the requirements and technical constraints. Write meaningful prose and a corresponding Z artifact for each component. The prose records purpose, definitions, responsibilities, requirement IDs, behavior, constraints, assumptions, dependencies, properties, proof obligations, and limitations as applicable. Architecture also records demarcation, responsibility assignments, interfaces, permitted and forbidden dependencies, and composition rules. Formalize its structural restrictions and introduce state only where the modeled system requires it. Choose mathematical domains, state, initialization, operations, success and failure cases, and predicates according to approved requirements. Preserve traceability with Z comments such as `% R-001`. Make shared states, initialization, operations, cross-module invariants, and frame conditions explicit in the source paragraphs. Give each module a complete functional scope according to the stated demarcation.
3. **Formulate hypotheses.** For each relevant hypothesis record requirement IDs, symbols, mathematical statement, assumptions, argument, suitable tool, and concrete check. Investigate satisfiability, initialization, operation feasibility, failure cases, undefined expressions, invariant preservation, unreachable behavior, vacuity, and conflicting architecture or interface constraints. Distinguish the agent's reasoning from check results.
4. **Compile.** Run the compiler below and retain the source mapping in relevant diagnostics. Confirm that rerunning with unchanged inputs produces the same bytes.
5. **Analyze the unified model.** Discover the current Z-Spec MCP schemas and run `doctor` to verify availability. Check `compilation.tex` with Fuzz through MCP for syntax, types, and references. Analyze the same compilation with applicable ProB tools. For ProZ state machines, use an `Init` with one state schema inclusion and explicit initialization predicates. For declarative models, use supported mathematical queries or a justified explicit validation model within the formal analysis unit. Select animation, model checking, assertion or deadlock testing as appropriate. Check initial-state existence, reachable required operations, and vacuity before drawing conclusions from invariants. Log versions, parameters, bounds, failures, counterexamples, and outstanding obligations.
6. **Correct and rerun.** Map each diagnostic to its source and requirements. Fix the original pair, recompile, rerun affected analyses and reevaluate hypotheses. Use the `tries` value in [config.json](../config.json) as the maximum number of correction passes per execution. Escalate contradictions or choices that need a requirement change. Preserve the original intent and the record of all material findings.
7. **Extract and assess the graph.** Run the graph script after applicable formal checks pass. Compare extracted dependencies with formal architectural restrictions and their machine-checkable declarations. Explain restrictions that require separate formal or manual review. Report unresolved, ambiguous, or unsupported dependencies. Evaluate the dependencies and execution groups before release to EE.
8. **Archive and report.** After successful analysis and conformity review, verify and write the semantic traceability manifest and register the architecture as described below. Emit complete feedback. Accept only after the input, traceability, consistency of source pairs, reproducible compilation, unified Fuzz and applicable ProB checks, hypothesis evaluation, dependency resolution, architecture conformity, memory registration, and feedback criteria are satisfied. Scope every conclusion to its evidence.

## Z subset and compilation

Write Fuzz-compatible Z-LaTeX with UTF-8 source files and ASCII Z identifiers. Place `\begin` and `\end` markers on their own lines, with optional comments. Use `zed` with one given-set declaration, free type, or abbreviation per environment. Use `axdef` for typed global constants, relations, or functions and optional defining predicates. Use named `schema` paragraphs for state, operation, initialization, and property schemas. Separate declaration and predicate rows with `\\` or `\also`, and use `\where` for the predicate boundary. Schema names use ASCII letters and digits, starting with a letter. Other identifiers also allow escaped underscores. Use explicit function and relation types in axdef when their dependencies need classification. Keep a single global namespace.

Use direct schema inclusions, decorated inclusions (prime, Delta, Xi), and named schema compositions expressed by conjunction or disjunction. Use explicit variable declarations, input and output decorations, primed state fields, parenthesized expressions, set expressions and comprehensions, tuples, relations, functions, and the Z toolkit operators recognized by the tokenizer. Quantifiers and lambda expressions use explicitly typed binders, semicolons between declarations, an optional guard, and `@` or `\spot` before the body. A binder scopes over the remainder of its enclosing expression or predicate row. Parenthesize nested binders in guards or operands that end before the enclosing expression. Write finite integer literals as decimal digits.

Use standalone `\input{path}` or `\include{path}` directives between paragraphs for explicit component imports. The pathname, optionally without `.tex`, must uniquely identify another original formal source relative to the CS root or the including file. Imports add declaration-order requirements and their own graph evidence. The compiler resolves each source once and records the directive in a comment. Plain fragments and basic article wrappers with Fuzz/Zed package lines are accepted. Place prose in paired Markdown or TeX comments. Generic schemas, schema hiding/renaming, explicit binding literals, custom macros, custom operator templates, external includes, and unsupported commands or environments require rewriting in the subset or a documented blocker. Fuzz validates Z grammar and types. The custom tokenizer resolves references and ordering within this subset.

From the Harness System root:

```sh
node cs-creator/scripts/compile_specifications.js /path/to/CS
node cs-creator/scripts/generate_dependency_graph.js /path/to/CS
node cs-creator/scripts/cs.test.js
```

The compiler discovers pairs, indexes global symbols and scoped references, resolves imports, and emits a stable topological ordering of Z paragraphs into one article with the Fuzz package. Architecture paragraphs have first preference when ready. Global duplicates, unresolved symbols, and impossible paragraph order produce structured errors. Derived compilations are excluded from discovery. The compiler preserves source semantics, requirement comments, and paragraph contents, and reports source and compilation line ranges. The generated file has no timestamps or environment-specific paths. Publish a graph only after checking the current compilation. The graph script checks byte correspondence with a freshly computed compilation. The workflow records actual formal evidence in feedback.

## Graph contract and architecture rules

`graph.json` schema version `1.0` uses root-relative paths. An edge `A -> B` means A formally depends on B. Every edge preserves the symbol, dependency kind, 1-based file/line/column, and containing declaration. A node records ID, type, Markdown and TeX paths, and declared symbols with their kind and position. Repeated references preserve separate evidence. The extractor resolves local declarations, inherited schema fields, input/output and primed fields, typed binders, and recognized toolkit builtins before resolving global references. Function applications are identified by juxtaposition with an argument atom. A mathematical dependency says which definition is used. Record a separately modeled operational interaction with a directive.

In `architecture.tex` outside paragraphs, mirror applicable formal dependency policies with comments:

```tex
% cs: policy allowlisted
% cs: cycles deny
% cs: allow invoice -> ledger
% cs: deny ledger -> invoice
% cs: interaction invoice -> ledger Posting is modeled by PostInvoice.
```

`policy open` permits edges unless denied. `policy allowlisted` requires an explicit allow for each edge. A deny takes precedence. The defaults are open policy and forbidden cycles. Review the defaults against the approved architecture. Comments authorize only their stated rules and never derive permission from observed references. Put allow, deny and cycle decisions in the architecture file. Interaction comments can also occur in the source component and must describe an interaction expressed in its formal model. Determine other architectural properties in the formal analysis and record any uncovered restrictions in feedback.

The JSON fields are `schemaVersion`, `nodes`, `edges`, `interactions`, `architecturePolicy`, `unresolvedReferences`, `ambiguousReferences`, `cycles`, `architecturalViolations`, `executionOrder`, `executionGroups`, and `executionBatches`. For acyclic graphs, the order is prerequisites-first and the execution groups are topological waves of independent components. Architecture sorts first among components ready at the same time. Permitted cycles are represented by strongly connected groups and scheduled together in `executionBatches`, with `executionOrder: null`. Each batch contains one or more independent groups. An invalid extraction returns diagnostics and does not publish a new graph. Treat previous derived results as stale after any source edit until the workflow succeeds again.

## Z-Spec MCP capabilities

The observed zspec 0.21.0 server exposes `doctor()`, `check(file)`, `animate(file, steps?, setsize?)`, `model_check(file, setsize?, max_ops?, timeout?)`, and `test(file, setsize?, max_ops?, timeout?)`. Use absolute paths and milliseconds for `timeout`. Check the registered schemas at execution time. If the server is installed but the session omits it, use the installed MCP server through an authorized local MCP client, with diagnostics and scratch output confined to the execution workspace. Record missing binaries, disabled servers, unsupported checks, timeouts, and inconclusive results. A successful type check establishes syntax and typing. Report the precise scope of bounded state exploration. Preserve tool diagnostics even when the output contains conflicting success indicators.

## Architectural memory and feedback

Register a new accepted architecture at `memory/<project>-<descriptor>-<short-random-id>/v1/`. Create the identity once, ensure the directory is new, and copy `architecture.md` and `architecture.tex` byte-for-byte. Reuse an existing matching version after confirming both files. For an evolved architecture, preserve the identity and allocate a new version directory exclusively. Verify the copied bytes and report the relative archive path. The archived description should state applicability, demarcation, reusable and project-specific properties, limitations, and external mathematical dependencies. Synthetic tests use temporary directories and do not register memory.

Write `feedback.md` with:

- Status (`accepted`, `blocked`, or `incomplete`), requirements analyzed, requirement-to-source/property traceability, and assumptions.
- Ambiguities, missing data, suspected and confirmed contradictions, and proposed clarifications.
- Each hypothesis with its mathematical argument, formal result, and classification. Use supported by reasoning, supported by bounded exploration, established within a stated verified scope, refuted by counterexample, confirmed contradiction, inconclusive, or unsupported.
- Compilation, Fuzz and ProB results, scope and parameters, counterexamples, corrections, proof obligations, and limitations.
- Dependency extraction and conformity results, architectural violations, and memory registration status. Mark stages that did not run explicitly.
