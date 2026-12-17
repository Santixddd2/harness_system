# CS Debug V1

Use CS Debug to diagnose unexpected behavior, correct formal specifications, refine or add requirements, and identify contradictions between requirements and specifications. The agent localizes observations and formulates diagnostic cases. HakuCs supplies the recorded traceability and an isolated verification workspace.

## Input and localization

Use the user's `debug.md` and the original requirements Markdown or its directory. Read each observation, the original requirements, the CS source pairs and the relevant parts of `graph.json`. Identify the component IDs that could account for each observation. Use the exact IDs from the graph. Treat the modules as candidates for review. If localization is inconclusive, record the information needed to continue.

Create `debugging.json` next to `debug.md`. Use schema version `1.0` and a nonempty `observations` array. Assign each observation a stable, unique ID of the form `ERR-001` (`ERR-` followed by digits). Each record has `id`, nonempty `observed`, `expected` (nonempty text or `null` when unknown), `moduleIds` (unique graph IDs) and `ambiguities` (unique nonempty strings). An empty `moduleIds` explicitly records a failed localization. Explain missing expected behavior or localization in `ambiguities`. Preserve existing IDs as cases are refined. Keep proposed new requirements in the diagnosis until they are recorded in the candidate workspace.

## Command line

```sh
HakuCs --debug "/path/to/debugging.json" --workspace "/path/to/requirements.md"
```

The workspace argument also accepts a directory with exactly one Markdown file. The command resolves the CS directory using `cs_output_directory` or the default `CS/`. It reads the original requirements, compilation, graph, specification pairs and `modules/traceability.json`. It validates observation IDs, graph IDs and paths, traceability links, named schemas and original requirement IDs and descriptions. Traceability requires the workspace template's `ID | Origin | Statement` table. An existing CS without a manifest needs semantic traceability from its modeling agent before it can be used here.

Exit code `0` returns the same JSON object written to `debugging_list.json`. Exit code `1` returns `{"ok":false,"status":"error","error":"..."}` on stdout. The `-run` agent handoff retains exit code `2`.

| Output field | Contents |
| --- | --- |
| `ok`, `status`, `schemaVersion`, `output` | On success, `true`, `context_ready`, `1.0` and the absolute report path. |
| `workspace` | Absolute paths under the keys `requirements`, `cs`, `graph` and `traceability`, plus a `sourceSha256` fingerprint of the graph, traceability and source pairs. |
| `baseline` | Entries `compilation` and `requirements`. Each has `original`, `copy` and `sha256` for the original bytes copied into the baseline. |
| `candidate` | Absolute paths under `compilation` and `requirements`. |
| `observations` | The original `id`, `observed`, `expected` and `ambiguities`, plus `localization` and three arrays of components. |

The observation has `localization: "located"` or `"unlocated"`. Its `directModules` preserve the input order. The graph uses edges from the component to its prerequisite. `prerequisites` follows those edges, and `dependents` follows them in reverse. Both include transitive neighbors sorted by ID, excluding the directly listed components. Each traversal visits a component at most once. The arrays for an unlocated observation are empty. A graph edge provides a reason to review the connected component.

Each component lists `id`, `type`, absolute paths `md` and `tex`, and `requirements`. Each requirement includes `id`, `origin`, `description`, `schemas` and `justification`. HakuCs retrieves the text and origin from the original Markdown and the semantic relationship from the manifest. The command performs file-based retrieval and initializes the copies. The agent performs diagnosis, case authoring, formal tool execution and candidate editing.

## Workspace layout

Use the directory containing the user's `debug.md`. Keep it outside the original `architecture/` and `modules/` source directories.

```text
debug-workspace/
├── debug.md
├── debugging.json
├── debugging_list.json
├── baseline/
│   ├── compilation.tex
│   └── requirements.md
├── cases/
│   ├── ERR-001.tex
│   ├── ERR-001.json
│   ├── ERR-002.tex
│   └── ERR-002.json
└── candidates/
    ├── compilation.tex
    └── requirements.md
```

HakuCs creates the baseline and candidate copies byte-for-byte, using `requirements.md` as the local name and recording the original name in the report. Treat the baseline as immutable. A rerun checks the original paths, SHA-256 hashes and CS source fingerprint against the previous report and compares the actual baseline bytes. Use a fresh debug workspace if the original inputs changed. Existing candidate files retain the agent's edits on reruns. The agent creates `cases/` when it begins diagnosis.

## Case records

Keep one stable JSON record per observation, including unresolved cases. For a formalizable observation, write the corresponding Z fragment in `cases/<id>.tex`. Include only the diagnostic property, schema or sequence needed for that case. Store the following fields in `cases/<id>.json`.

| Field | Contents |
| --- | --- |
| `id`, `expected` | Observation ID and expected behavior being evaluated. |
| `requirements`, `components` | Original requirement IDs and relevant component IDs, schemas or operations, predicates and invariants. |
| `hypotheses` | Possible explanations and how each will be checked. |
| `baseline`, `candidate` | Verification results for the corresponding compilation, including tool and version, commands or tool inputs, parameters, tested scope, diagnostics and verdict. Use `null` for checks pending execution. |
| `counterexamples` | Counterexamples with the stage, inputs or trace, and observed outcome. |
| `changes` | Original component and schema names, requirement IDs added or modified, concrete differences, justification, and any proposed technical Markdown edits. |
| `status`, `limitations` | Diagnostic status and outstanding information or tool limits. Example statuses include `pending`, `needs_clarification`, `confirmed`, `implementation_candidate`, `inconclusive` and `candidate_verified`. Record human decisions here or in a `review` field. |

## Workflow

1. **Analyze an observation.** Use the direct modules and the graph context to identify requirements, schemas, operations, predicates and invariants. Determine whether the expected behavior is formalized, whether requirements are incomplete or contradictory, and whether the evidence points to the formal specification or the application implementation. Ask the user to resolve material ambiguities before modifying the candidate.
2. **Formulate a diagnostic case.** Express the expected behavior using a precondition, postcondition, invariant, property, use case or operation sequence. Check operation enablement under the stated conditions, the existence of transitions with the expected outcome, and the possibility of opposing outcomes as applicable. For a nonformalizable observation, record the reason and what evidence could resolve it.
3. **Evaluate the baseline.** Discover the available z-spec tool schemas and run `doctor`. Use Fuzz through `check` for syntax and types. Select applicable ProB/ProZ tools such as `animate`, `model_check` or `test` for enabled operations, traces, assertions and bounded exploration. If a tool needs a full unit, create a temporary file in the debug workspace with the diagnostic fragment inserted before the compilation's closing document marker. Keep the original predicates and state space intact. Check which operations ProZ exposes in the instrumented unit against the original. If the case changes that set, use the original unit for conclusions about original operation coverage or deadlocks and record the scope of the instrumented result. If z-spec is disabled, record the blocker or use an enabled temporary verification workspace. Remove temporary units and tool sidecars after recording the evidence.
4. **Edit the candidate.** Work on one observation at a time with a single cumulative `candidates/compilation.tex`. Edit that file directly. Record requirement refinements or additions in `candidates/requirements.md`, preserving existing IDs where applicable. Document technical specification changes as case proposals. Record concrete changes and their original source ownership. Justify any scope expansion before editing additional schemas. Diagnose implementation-only issues as implementation candidates for subsequent EE work.
5. **Evaluate the candidate.** Use the same diagnostic case and comparable tool parameters. Check existing cases and relevant invariants for regressions. Keep instrumented units temporary and case fragments separate from the candidate compilation. Record tool failures, bounds, unsupported properties and counterexamples in the case JSON. Treat unavailable or insufficient evidence as inconclusive and scope any absence of counterexamples to the exploration performed. Change a case's expected behavior only when the user changes the intent and record that decision.
6. **Review with the user.** Present the interpretation, linked requirements and modules, probable or demonstrated cause, Fuzz and ProB evidence, counterexamples, before and after results, experimental changes, proposed requirement changes and remaining limitations. Record conceptual approval, rejection or clarification. Repeat the cycle as needed. When the user approves the exact cumulative candidate and change list for publication, record the hashes and use [CS Publish](PUBLISH.md).

## Example

Given a CS whose `wallet` module links `R-001` to `RejectWithdrawal`, the user can provide `/work/wallet-debug/debug.md` with this observation.

```md
- With a balance of 10, a withdrawal of 15 can succeed. It should be rejected and leave the balance at 10.
```

After reading the original workspace and identifying `wallet`, the agent writes `/work/wallet-debug/debugging.json`.

```json
{
  "schemaVersion": "1.0",
  "observations": [
    {
      "id": "ERR-001",
      "observed": "With a balance of 10, a withdrawal of 15 can succeed.",
      "expected": "Reject the withdrawal and preserve the balance of 10.",
      "moduleIds": ["wallet"],
      "ambiguities": []
    }
  ]
}
```

```sh
HakuCs --debug "/work/wallet-debug/debugging.json" --workspace "/work/wallet/requirements.md"
```

The report lists `wallet` under `observations[0].directModules`, with `R-001`, its original statement and `RejectWithdrawal`. Suppose `wallet` depends on `ledger`. The report also places `ledger` under `observations[0].prerequisites`. The agent records its hypothesis in `cases/ERR-001.json` and writes the withdrawal property in `cases/ERR-001.tex`. It checks the original case against `baseline/compilation.tex`. If the evidence supports a formal correction, it edits `candidates/compilation.tex`, reruns the case and reports the observed results for review.
