# CS Publish V1

Use Publish to transfer a reviewed debug candidate into the original CS. First run [CS Debug](DEBUG.md), verify the candidate for each observation, and record the user's explicit approval of the final cumulative candidate and its source changes.

```sh
HakuCs --publish "/work/wallet-debug" --workspace "/work/wallet"
```

The source directory contains `debugging_list.json`, `baseline/`, `cases/` and `candidates/`. The destination must resolve to the CS directory, the original requirements Markdown, or its parent directory as recorded by `--debug`. The command requires Fuzz. It uses `HAKU_FUZZ` when set and otherwise looks in `~/.local/bin/fuzz` or `PATH`.

## Approved case record

In `cases/<id>.json`, record one change entry per case and affected component. Leave `changes` empty on cases that contribute no edits. This example refines an existing requirement and projects one changed schema and an explicit technical replacement back to the `wallet` pair.

```json
{
  "id": "ERR-001",
  "status": "candidate_verified",
  "changes": [
    {
      "module": "wallet",
      "description": "Preserve the balance on a rejected withdrawal.",
      "requirements": { "modified": ["R-001"] },
      "schemas": { "modified": ["RejectWithdrawal"] },
      "technical": {
        "before": "A rejected withdrawal reports an error.",
        "after": "A rejected withdrawal reports an error and preserves the balance."
      },
      "traceability": [
        {
          "id": "R-001",
          "schemas": ["RejectWithdrawal"],
          "justification": "The rejection schema constrains the post-state balance."
        }
      ]
    }
  ],
  "review": {
    "status": "approved",
    "candidateSha256": {
      "compilation": "<sha256 of candidates/compilation.tex>",
      "requirements": "<sha256 of candidates/requirements.md>"
    },
    "changesSha256": "<sha256 of UTF-8 JSON.stringify(changes)>"
  }
}
```

Retain the diagnostic evidence fields described in DEBUG. Record `review.status` only after the user approves the exact candidate bytes and change list. Calculate the candidate hashes over file bytes and the change-list hash over `JSON.stringify(record.changes)`, with no added newline. Existing conceptual approvals without the hashes need to be bound to the exact candidate and change list after explicit review. Any later changes to the cumulative candidate require approval of the resulting version.

The `requirements` and `schemas` maps accept `added`, `modified` and `removed` lists. Omit empty lists. Requirement IDs come from the original and candidate requirement rows. If a changed requirement is linked to more than one component, record its impact for each linked component. Each changed named Z schema has one owning case and module. Use the existing owner for a revised or removed schema, and assign the owner explicitly for a new schema. A move between components requires a separately modeled source revision.

Optional `technical` updates replace one exact, unique substring in the module's Markdown. Optional `traceability` entries add or replace requirement associations and can remove persistent links using `{"id":"R-001","remove":true}`. The command synchronizes descriptions from the approved requirements, drops links to removed requirements and drops references to removed schemas. Keep diagnostic schema names distinct from the names of new production schemas.

## Validation and writes

The command checks original paths and baseline hashes together with the fingerprint of the source pairs, graph and traceability. It checks that the approved change lists cover the actual differences. It edits only named schema paragraphs in existing source pairs, requirement table rows, and explicit Markdown replacements and traceability updates. Changes to other Z paragraphs, module layouts or other sections of the requirements workspace require a source revision.

Publish stages the source pairs, rebuilds Z compilation, compares its paragraphs to the candidate, validates the graph and traceability, and type-checks both the approved candidate and the rebuilt compilation with Fuzz. The graph is written only when its derived content changes. ProB and other behavioral evidence remain in the debug cases for review. Publish uses the approved candidate bytes and does not rerun those case checks.

A lock serializes publication to the same CS. Files are prepared beside their destinations, with the pending changes record written last. If a write fails, the command restores the originals it already replaced. A process termination during the write sequence can require manual recovery using the temporary backups and lock directory. The debug artifacts remain available for audit.

## Result and pending changes

The command writes JSON to stdout. On exit code `0`, `status` is `published` or `already_published`. The result includes `publicationId`, `cases`, grouped `requirements`, `modules` with their schema changes, `filesUpdated`, `validation` and the absolute `pendingChanges` path. Exit code `1` returns `status: "error"` and `errors`, which includes any restoration failures.

`<CS>/pending_changes.json` has `schemaVersion: "1.0"` and a `changes` array. Each record includes `id`, `publicationId`, `caseId`, `module`, grouped `requirements` and `schemas`, root-relative `specifications.md` and `specifications.tex`, `description` and `status: "pending"`. One record represents one case and affected module. Repeating a recorded publication returns `already_published` without inserting duplicates. Later publications retain earlier records.
