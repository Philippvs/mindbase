# React Firebase Template

GitHub template for new Vite + React + TypeScript + Firebase apps, with the same local emulator DX and agent rules used across your projects.

## Stack

- React 19 + Vite + TypeScript (strict)
- Material UI
- TanStack Router + TanStack Query
- Firebase (Auth, Firestore, Storage, Functions) + Emulator Suite
- Valibot for boundary validation
- `pnpm`, ESLint, Prettier, Vitest, Playwright

## Use as a GitHub template

1. Push this repo to GitHub.
2. Settings → **Template repository**.
3. Create new repos with **Use this template**.

Then replace `demo-react-firebase-template` in `.firebaserc`, `scripts/emulator-ports.mjs`, and `src/data/emulatorPorts.ts`, and fill `.env` from `.env.example`.

## Prerequisites

- Node 22+
- `pnpm`
- Java 21+ (Firestore emulator)

## Setup

```bash
pnpm install
npm --prefix functions ci
cp .env.example .env
```

## Daily development

```bash
pnpm dev:local
```

Starts emulators, seeds a demo user, and Vite:

| URL         | Port                  |
| ----------- | --------------------- |
| App         | http://127.0.0.1:3100 |
| Emulator UI | http://127.0.0.1:4100 |

Demo login (after seed): `demo@example.com` / `password123`

Ports are non-default so this stack can run next to other Firebase projects. Free them with:

```bash
pnpm free:ports
```

Vite only (no emulators): `pnpm dev`

## Scripts

| Script                               | Purpose                                   |
| ------------------------------------ | ----------------------------------------- |
| `pnpm dev:local`                     | Emulators + seed + Vite                   |
| `pnpm free:ports`                    | Kill listeners on template ports          |
| `pnpm emulators`                     | Emulators only                            |
| `pnpm seed`                          | Seed running emulators                    |
| `pnpm typecheck` / `lint` / `format` | Quality                                   |
| `pnpm test`                          | Vitest (architecture, schemas, port sync) |
| `pnpm test:functions`                | Function unit tests                       |
| `pnpm test:functions:integration`    | Auth and Firestore emulator tests         |
| `pnpm test:e2e`                      | Playwright against emulators + Vite       |
| `pnpm test:e2e:install`              | Install Chromium for Playwright           |
| `pnpm verify`                        | Unit/build gate                           |
| `pnpm verify:e2e`                    | `verify` + Playwright                     |
| `pnpm build` / `deploy`              | Hosting build / deploy                    |

### Playwright

```bash
pnpm test:e2e:install   # once
pnpm test:e2e           # starts emulators, seeds demo user, runs smoke journeys
```

Specs live in `e2e/`. The webServer entry is `scripts/start-e2e.mjs` (same ports as `dev:local`, no Emulator UI).

## Architecture

Layers (enforced by `src/architecture.test.ts` + ESLint):

`routes` → `pages` → `components` → `hooks` → `data` → `firebase.ts`

Routing APIs stay in `src/routes/`. See `AGENTS.md` and `.cursor/rules/`.

## Mindbase

ChatGPT connects with OAuth. Sign in with Google on the consent page. The site then issues a token for your account.

Mindbase stores curated personal knowledge in Cloud Firestore. A remote MCP server lets a client find that knowledge, read one entry, save a short discussion, update an entry, and link two entries. The server does not store chat transcripts. When you want to reuse a finding, save that finding.

Decisions for this shape are in [docs/adr/0001-mindbase.md](docs/adr/0001-mindbase.md).

### Connect ChatGPT

The production MCP URL is `https://philipps-mind.web.app/mcp`.

1. In ChatGPT, add a remote MCP server.
2. Paste that URL.
3. On the consent page, choose Sign in with Google.
4. Choose Allow ChatGPT.

The access token lasts one hour. A refresh token lasts 30 days. The scope is `knowledge`.

A local client can still send a Firebase ID token. The local MCP URL is:

`http://127.0.0.1:5101/demo-react-firebase-template/europe-west8/mcp`

1. Run `pnpm dev:local`.
2. Sign in as `demo@example.com` / `password123`.
3. Copy the ID token. The token expires after about one hour.
4. Send `Authorization: Bearer <token>` on every request.

Authorization server metadata is at `https://philipps-mind.web.app/.well-known/oauth-authorization-server`. The protected resource document names that same site as the authorization server.

### Tools

| Tool                      | Result                                                                                               |
| ------------------------- | ---------------------------------------------------------------------------------------------------- |
| `search_knowledge`        | Compact hits. Default 5. Maximum 20. Pass `cursor` to continue. A topic id can replace the query.    |
| `get_knowledge`           | Full text, sources, topics, and relationships for one id.                                            |
| `get_context`             | Short context: provenance, topics, sources, and links. No full text. No database export.             |
| `save_discussion`         | One discussion source and 1 to 10 findings. The result says created, reused, or conflict.            |
| `update_knowledge`        | Changes the fields you send, including sources, topics, and `claimKind`. Refreshes the search index. |
| `create_relationship`     | Links two existing entries. The same link is reused. A self-link is rejected.                        |
| `upsert_source`           | Creates or reuses a source. A discussion can link original sources.                                  |
| `upsert_topic`            | Creates or reuses a topic by name or alias.                                                          |
| `find_candidates`         | Related entries by shared terms. A shared topic alone is not a hit.                                  |
| `start_analysis`          | Prepares context for ChatGPT. Does not judge meaning and does not store a link.                      |
| `record_analysis`         | Stores a ChatGPT judgment as a proposal. Does not accept it.                                         |
| `get_analysis`            | One analysis run, including proposals and their sources.                                             |
| `list_analyses`           | Recent analysis runs.                                                                                |
| `review_proposal`         | Accept, reject, or edit a proposal. Accept is the only path that stores it.                          |
| `set_analysis_automation` | Turns scheduled context preparation on or off. Off is the default.                                   |

A reused record is unchanged. A conflict has the same type and title but different content. The function does not overwrite it and does not create a second document.

### Data model

All knowledge data is under `users/{uid}`.

| Collection          | Contents                                                                                                                 |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| `sources`           | A book, article, study, podcast, discussion, note, project, or other origin. A discussion can point at original sources. |
| `knowledge`         | One finding, principle, hypothesis, interpretation, question, or observation. Optional `provenance.claimKind`.           |
| `topics`            | A named area, with optional aliases. `save_discussion` does not create topics.                                           |
| `relationships`     | An explicit link between two knowledge entries.                                                                          |
| `search_index`      | Derived tokens for lexical search, including topic names and aliases. The knowledge document stays the source of truth.  |
| `migration_runs`    | A record of an operator backfill. The owner can read it. Client writes are denied.                                       |
| `analysis_runs`     | One analysis pass: proposals, contradictions, syntheses, model, and status. Not knowledge until accepted.                |
| `analysis_queue`    | New entries waiting for a scheduled context pass. Written only while automation is on.                                   |
| `analysis_settings` | `enabled` and `batchSize` for that user. Missing means off.                                                              |

The owner can read these documents. Client writes are denied, so the index cannot drift from the entry. The function writes with the Admin SDK only after the token maps to that uid. Another uid is a different path, so a cross-user read is not found.

Profile rules for `users/{uid}` are unchanged. The owner can create a profile with role `user`. The owner cannot update that profile and cannot create role `admin`.

### Search

Search is lexical. It is not a semantic search.

The function folds case. It folds German umlauts (`ä` becomes `ae`, `ö` becomes `oe`, `ü` becomes `ue`, `ß` becomes `ss`). It drops a fixed stopword list. Every remaining query term must be present. A query with more than 8 terms is rejected. A query that is only stopwords is rejected.

Firestore reads index rows that contain the longest term, with `array-contains`. When the other terms, the topic filter, and the type filter all match, the function keeps the row. Sort order is newest `updatedAt`, then document id. One request reads at most 100 index rows. A cursor continues that same query. When the query changes, the function rejects the cursor.

A different word form does not match. A word past the 200 token cap does not match. Put the claim in the title or the summary.

`find_candidates` uses the same index. It keeps an entry when at least two distinctive terms overlap. `search_knowledge` still requires every term. Neither tool is semantic search.

### Analysis

The signed-in review page is `/analysis`. A proposal is not a knowledge entry and not a relationship. Accept stores a relationship through the same path as `create_relationship`, or a derived synthesis through `save_discussion` with `claimKind: derived`. Reject stores nothing. An existing title is not overwritten.

ChatGPT classifies the entries. Mindbase does not. `start_analysis` returns the entries, the sources, and the existing links. `record_analysis` stores the judgment. The model id is `chatgpt-mcp`. Shared words only select candidates. They are not a classification. Sources and authors are copied from the entries. `get_analysis` accepts the run id or a proposal id from one of the 20 newest runs.

Automatic context preparation is off until `set_analysis_automation` sets `enabled` to true. New entries are then queued. A daily job prepares one small batch per user with candidate search. It does not judge meaning and it does not read the whole collection. Turn it off to stop new queue items. The schedule still deploys. With the switch off it does not start a run.

Details are in [docs/knowledge-analysis.md](docs/knowledge-analysis.md).

### Authentication

The web app uses Google sign-in. The local emulator also keeps the email and password form.

ChatGPT uses the authorization code flow with PKCE S256. The client is public. There is no client secret. The access token audience is the MCP URL. The issuer is `https://philipps-mind.web.app`.

The function also accepts a Firebase ID token for the same project. It rejects a missing token, an invalid token, an anonymous user, and a token for a different project. `users/{uid}` comes from the verified token.

Before you deploy, set `MINDBASE_OAUTH_SECRET` in Secret Manager. The value must have at least 32 characters. Do not commit the value.

### Deploy

1. Make sure that `.firebaserc` names `philipps-mind`.
2. Build the SPA with the web app config for that project. Do not set `VITE_USE_FIREBASE_EMULATORS`.
3. Run `firebase deploy --only auth,functions,firestore:rules,firestore:indexes,hosting`.

Hosting sends `/mcp` and the OAuth paths to Cloud Functions. `/oauth/consent` stays on the SPA. Cloud Run invocation is public. The bearer token is the application gate. There is no anonymous MCP mode.

### Function tests

1. Run `pnpm test:functions` for unit tests.
2. Run `pnpm test:functions:integration` for the Auth emulator and the Firestore emulator.
3. Run `pnpm verify` for the app gate and the function unit tests.

The integration command uses project `demo-react-firebase-template`. It does not touch the production project.

## Agent skills

Project skills live under `.agents/skills/`:

- Firebase basics / auth / Firestore / hosting / rules auditor
- Frontend design

## New Firebase project checklist

1. Create a Firebase project; enable Auth (Email/Password), Firestore, Storage, Functions.
2. Update `.firebaserc` and env vars.
3. Deploy rules and indexes: `firebase deploy --only firestore:rules,firestore:indexes,storage`
4. Deploy functions: `firebase deploy --only functions`
5. When the SPA is ready, deploy hosting with `pnpm deploy`.
