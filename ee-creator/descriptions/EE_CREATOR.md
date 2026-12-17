# EE-Creator V1

Haku runs implementation attempts against an approved CS V1 object and accepts each component using its independently reviewed Semantic Acceptance Test (SAT). Haku uses Node.js, Git, and Linux flock.

## Run

From the Harness System root, install its existing SDK dependency and register Haku from the EE scripts package.

```sh
npm install
cd ee-creator/scripts
npm link
Haku -execute "/path/to/harness"
Haku -getmemory "/path/to/harness" -- 5
```

The entry points also work as `node ee-creator/scripts/main.js` and `node ee-creator/bin/ee.js` from the Harness System root. `-getmemory` without a limit returns the complete memory. With a positive integer limit it returns the latest attempt records in descending reservation order and module state summaries. The read command performs no execution.

Haku accepts one CS at the Harness root or in an immediate child directory. The CS supplies `graph.json`, the architecture pair, and module pairs. Use `scripts/config.json` to select `general_configurations.threads.mode`, `max_concurrency`, `max_tries`, `provider`, `model`, `reasoning_effort`, `timeout_ms`, and `sat_timeout_ms`. `HAKU_MODEL` can supply the model for a single invocation. Set the top-level `repository` path relative to the Harness or use `HAKU_REPOSITORY` if the Harness sits outside the target Git repository. The first run pins the target base commit and uses tracked content. Select `workspace-write` or `read-only` for the implementation role as applicable. OpenAI uses the installed Codex SDK with its existing login or `OPENAI_API_KEY`. DeepSeek uses the same SDK with a Responses API provider and requires `DEEPSEEK_API_KEY` and a compatible model.

## Execute pending changes

After `HakuCs --publish` writes `pending_changes.json` at the CS root, run Haku with the same Harness directory you use for its execution memory.

```sh
Haku --execute_pending "/path/to/harness"
```

Haku reads schema version `1.0`, groups `pending` entries by component ID, and verifies their Markdown and Z paths against the CS graph. It schedules those components and any prerequisites needed to accept them. It reuses accepted dependencies and starts a pending revision from the component's prior accepted implementation when available. If the specification context is unchanged, a pending revision still requires a new SAT when the previous revision already had one. Review the SAT handoff and repeat the same command.

The implementation agent receives the change IDs, case IDs, affected requirements and schemas, absolute specification paths and the published traceability path when available. `pending.implementation_files` contains absolute paths in the assigned worktree. Haku takes them from the prior accepted commit and optional `implementationFiles` entries on a pending record. Those entries are repository-relative paths and may name files to be created. If there is no path from either source, Haku uses Git-tracked paths whose directory or file stem matches the component ID. Use explicit paths when a publication needs an exact list of code locations. The publication artifact provides specification paths by default, and the agent uses the specification and repository to locate any additional implementation files.

The command returns the queue path, the scope's task statuses, SAT handoffs and a status for each selected change. Haku records a change as `implemented` in the EE memory after the component is accepted by SAT. Subsequent invocations skip those IDs and return `no_pending_changes` when the queue is exhausted. The publisher's JSON remains the publication record.

## SAT handoff

When a SAT needs review, `-execute` returns `sat_handoffs` with the module ID, source pair, architecture pair, prerequisite pairs, current context signature, next version and target path. Get the relevant execution history with `-getmemory`. The external principal agent uses the approved requirements and Z model to select observable acceptance cases, including appropriate success, failure, boundary, state, and integration cases. It reviews the criteria and writes the new SAT at the indicated path using exclusive creation. Add the review line as the first line of the file, substituting the exact signature supplied by the handoff.

```js
// haku-sat: {"context_signature":"value from Haku","reason":"Reviewed REQ-003 against the formal precondition and invariant"}
```

This review line records the principal's review. Preserve prior SAT versions. Publish a new version for changed acceptance semantics or an independently identified test defect, and state the reason in the review line. Retry implementation failures against the same SAT. Haku checks the source signature and runs a checked copy of the SAT before accepting any candidate. The implementation agent receives specification and feedback context, while Haku owns test execution and memory updates.

The SAT runs in an isolated candidate worktree as a standalone CommonJS JavaScript script. It receives `HAKU_WORKSPACE`, `HAKU_MODULE_ID`, and `HAKU_SAT_VERSION`. It can invoke the repository's test infrastructure from that directory. Have it write exactly one JSON object to stdout and exit zero for both semantic outcomes. A process failure, timeout, malformed output, mismatched counters or an empty test suite is a verification infrastructure failure. A valid result contains its top-level identity, a `passed` or `failed` status, `summary` counts for `total`, `passed` and `failed`, and a nonempty `results` list. Each result contains `requirement_id`, `property`, and `status`, with optional `expected`, `actual` and `feedback`. Each result must describe a real observed outcome. Passing cases establish executable evidence for those cases.

Run `Haku -execute` again after publishing the SAT. Haku records whether execution completed, remains blocked, failed, or partially completed. A non-completed execution returns a nonzero exit status and the last attempted and last accepted module records when available.

## Memory and worktrees

Summoner is the sole memory writer. A memory file in `scripts/core/memories/` starts with the canonical Harness directory and SHA-256 signatures. Same-name Harnesses receive deterministic path-derived suffixes. Haku uses advisory locks and atomic file replacement, persists attempts before calling agents, and retains failed, interrupted and previous-revision records. An interrupted attempt consumes its reserved try. Run Haku again to recover, using a fresh worktree for an interrupted attempt. The previous worktree is retained for inspection.

Per-component signatures cover the original Markdown and Z bytes. Context signatures include the architecture, direct prerequisite identities and their transitive specification contexts. The Harness record also hashes graph bytes and active SAT bytes. Specification revisions reset the budget for the affected components and retain history. A new SAT version for the same specification keeps the attempt budget. A failed candidate corrected in its recorded worktree can be reverified after exhaustion. Haku distinguishes test failures from unavailable test or agent infrastructure.

Monothread mode shares one logical implementation thread and resumes its provider session when supported. Multithread mode uses one logical thread per component and fills slots as prerequisites are accepted. Each component has an isolated Git worktree populated from accepted prerequisite commits. Haku retains accepted commits under `refs/haku/` and reports their IDs. The target checkout remains separate from these worktrees. An integration conflict blocks that branch. V1 rejects cyclic CS dependency groups.

Run the deterministic tests with `node ee-creator/scripts/ee.test.js` from the Harness System root. These tests use simulated providers with real Git operations, persisted memory, and executable JavaScript SATs.
