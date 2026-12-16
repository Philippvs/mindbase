# Knowledge analysis

ChatGPT judges meaning. Mindbase stores the result. You accept or reject it.

A Cloud Function cannot read the live ChatGPT conversation. The judgment arrives only when ChatGPT calls `record_analysis`.

## Record a judgment

1. Call `start_analysis` with a topic id or with knowledge ids.
2. Read the returned entries, sources, authors, and existing links.
3. Judge the pair yourself. Shared words are not a classification.
4. Call `record_analysis` with the run id and the judgment.
5. On `/analysis`, accept or reject the proposal.

Accept stores the link. Reject stores nothing.

## Who does what

ChatGPT reads the claims. It compares the authors. It sends the classification, the rationale, the claims, the limitations, and the confidence.

Mindbase finds candidate entries with the search index. It stores the judgment as a proposal. It does not infer a relation from shared words.

Firebase stores the documents, checks the ids, and enforces owner access.

## Tools

| Tool              | Result                                                               |
| ----------------- | -------------------------------------------------------------------- |
| `start_analysis`  | Context only. Model id is `chatgpt-mcp`. The run has zero proposals. |
| `record_analysis` | Stores judgments as proposals. It does not accept them.              |
| `get_analysis`    | One run. Full entries are loaded again from the knowledge ids.       |
| `list_analyses`   | Recent runs. Full entries are not attached.                          |
| `review_proposal` | Accept, reject, or revise one proposal.                              |

`search_knowledge`, `get_knowledge`, `get_context`, and `find_candidates` stay available. Use them when you need context and you do not need a run.

## Classifications

ChatGPT sends one of four values.

| Classification    | Stored relationship type |
| ----------------- | ------------------------ |
| `aligned`         | `supports`               |
| `complementary`   | `related_to`             |
| `contradictory`   | `contradicts`            |
| `different_scope` | `applies_to`             |

A judgment needs both knowledge ids from this run. It needs one claim for each id. The rationale has at least 40 characters. Limitations is a list, and it can be empty. Confidence is a number from 0 to 1.

The same open pair is updated. A second proposal is not created. A rejected classification cannot be recorded again on that run. An accepted classification is left unchanged.

## Syntheses

The title states the new conclusion. A title that starts with `Synthesis:` is rejected.

Mindbase appends a provenance line when the content does not already include every knowledge id. The line names the knowledge ids, the original source ids, and `claimKind: derived`. It says that the authors did not state the conclusion.

Accept writes the synthesis with `save_discussion`. It does not overwrite an existing title. The original entries stay unchanged.

A note that is not a synthesis uses `save_discussion` directly. `claimKind` is `direct`, `interpretation`, `derived`, or `unverified`.

## What a run stores

Collection: `users/{uid}/analysis_runs/{id}`.

The document does not store full entries. `get_analysis` loads them from `scope.knowledgeIds`.

| Field                   | Meaning                                                          |
| ----------------------- | ---------------------------------------------------------------- |
| `status`                | `pending`, `running`, `completed`, or `failed`                   |
| `scope`                 | Topic ids and the knowledge ids in this run                      |
| `links`                 | Existing relationships, at most 40                               |
| `relationshipProposals` | A proposed link. Status is `proposed`, `accepted`, or `rejected` |
| `syntheses`             | A derived note. `claimKind` is `derived`                         |
| `model`                 | `chatgpt-mcp`                                                    |
| timestamps              | `createdAt`, `updatedAt`, and the start and finish times         |

Older runs with model `evidence-v1` still load. New fields stay optional. No migration runs.

## Run identity

The document id is the run id. Proposal ids are fields on that document. They are not document ids.

`get_analysis` and `review_proposal` accept `runId`. `id` is an alias. If the value is a proposal id, a connection id, a contradiction id, or an author-comparison id on one of the 20 newest runs, the function loads that parent run. A knowledge id does not match. When the same proposal id exists on two runs, the newest run is returned.

## Review

Open `/analysis`. Read the rationale and the sources. Accept or reject.

Accept of a relationship creates the link. If that link already exists, accept updates the description, the classification, the confidence, the limitations, and the claims. It does not change the endpoints or the type. Reject writes no knowledge and no relationship.

## Automation

`users/{uid}/analysis_settings/config` holds `enabled` and `batchSize`. A missing document means off.

While enabled, a new finding is added to `analysis_queue`. The scheduled function `analyzeKnowledgeQueue` runs at 03:00 Europe/Berlin. It prepares context only. It does not judge meaning and it does not store a relationship. Leave the switch off.

## Limits

- The search index selects candidates. It does not classify them.
- One request does not load the whole knowledge collection.
- Proposal lookup covers the 20 newest runs.
- Cloud Functions do not call a language model.
- Do not enable automation. It creates context-only runs.

## Deploy

Deploy rules, indexes, functions, and hosting together:

```bash
firebase deploy --only firestore:rules,firestore:indexes,functions,hosting
```

The schedule needs the Cloud Scheduler API. Automation stays off until you enable it. Older entries stay as they are.
