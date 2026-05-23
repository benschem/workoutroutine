# Backend plan: single-user gym PWA → Cloudflare Workers + D1

## 0. Threat model recap (so the design choices make sense)

The current "security" model is path-token obscurity + Caddy basic-auth. We're replacing the edge with two things: an obscure Pages URL (no auth) and a Workers API behind basic-auth + CORS allowlist. The static shell, including `src/data/session.ts:1-730` (the workout plan), is still gated only by URL obscurity. That asymmetry is intentional (PWA-installable, no first-launch prompt) but worth calling out — see Open Questions §8.

---

## 1. D1 schema

### Key choice: `SessionRecord.at` is the primary key

`src/lib/storage.ts:162` deletes by `at`, `src/lib/storage.ts:181` orders inserts by `at`, and the client constructs `at` as `Date.now()` at session end. Introducing a server-side surrogate `id` would force the client to learn IDs only after a round-trip, breaking offline-first writes. Using `at` as the PK means a retried `POST /api/sessions` posts the same key and `ON CONFLICT DO UPDATE` makes it idempotent without the client tracking anything new. Collision risk (two sessions in the same millisecond) is zero in single-user practice — sessions are minutes apart at minimum.

### STRICT tables: yes

D1 supports SQLite STRICT. Catches type bugs at the boundary, cheap to add.

### `worker/migrations/0001_init.sql`

```sql
CREATE TABLE sessions (
  at              INTEGER PRIMARY KEY,
  location        TEXT NOT NULL CHECK (location IN ('gym','home')),
  completed_count INTEGER NOT NULL,
  removed_count   INTEGER NOT NULL,
  created_at      INTEGER NOT NULL DEFAULT (unixepoch('subsec') * 1000)
) STRICT;

CREATE TABLE session_entries (
  session_at      INTEGER NOT NULL
                    REFERENCES sessions(at) ON DELETE CASCADE,
  position        INTEGER NOT NULL,
  slug            TEXT NOT NULL,
  weight_kg       REAL,
  reps            INTEGER NOT NULL,
  sets_completed  INTEGER,
  PRIMARY KEY (session_at, position)
) STRICT;

CREATE INDEX session_entries_slug ON session_entries (slug);

CREATE TABLE outcomes (
  slug      TEXT NOT NULL,
  location  TEXT NOT NULL CHECK (location IN ('gym','home')),
  at        INTEGER NOT NULL,
  outcome   TEXT NOT NULL
              CHECK (outcome IN ('progress','hold','deload-suggested')),
  PRIMARY KEY (slug, location, at)
) STRICT;

CREATE INDEX outcomes_slug_location_at ON outcomes (slug, location, at DESC);

CREATE TABLE working_weights (
  slug       TEXT NOT NULL,
  location   TEXT NOT NULL CHECK (location IN ('gym','home')),
  kg         REAL NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (slug, location)
) STRICT;

CREATE TABLE meta (
  id                 INTEGER PRIMARY KEY CHECK (id = 1),
  last_worked_out_at INTEGER,
  last_location      TEXT CHECK (last_location IN ('gym','home'))
) STRICT;
INSERT INTO meta (id) VALUES (1);
```

Notes:
- `position` on `session_entries` preserves the order the client writes them in (`storage.ts:36`). `entries` is an ordered array in `SessionRecord`.
- `sets_completed` is `NULL` for full completion, matching the client's omit-on-completion convention (`storage.ts:25-28`).
- `meta` is a singleton row (`id = 1`) with typed columns. Two known scalars, no need for a key/value layer. If a future meta key is structured, add it as a column or a new table then.
- No foreign key on `outcomes.slug` / `working_weights.slug` to the exercise catalog. The catalog lives in code (`src/data/session.ts`), not D1.
- Size headroom: at the client cap of 500 sessions × ~10 entries × ~120 bytes = ~600 KB. D1 free tier is 500 MB. Three orders of magnitude clear.

Run with:
```
wrangler d1 migrations apply gym --local
wrangler d1 migrations apply gym --remote
```

---

## 2. Endpoints

All under `/api/*`. JSON in, JSON out. Errors: `{ "error": "<string>" }`. Status: 400 (Zod), 401 (auth), 500 (D1).

### `GET /api/state` — bulk read on app boot

Response (200):
```json
{
  "sessions": [
    {
      "at": 1716290000000,
      "location": "gym",
      "completedCount": 5,
      "removedCount": 0,
      "entries": [
        { "slug": "goblet-squat", "weightKg": 22.5, "reps": 8, "setsCompleted": 3 }
      ]
    }
  ],
  "outcomes": {
    "goblet-squat": [
      { "location": "gym", "outcome": "progress", "at": 1716290000000 }
    ]
  },
  "workingWeights": {
    "goblet-squat": { "gym": 22.5 }
  },
  "meta": {
    "lastWorkedOutAt": 1716290000000,
    "lastLocation": "gym"
  }
}
```

Query (one batch, reshape in JS):
```ts
const [s, e, o, w, m] = await env.DB.batch([
  env.DB.prepare(
    'SELECT at, location, completed_count, removed_count FROM sessions ORDER BY at ASC'
  ),
  env.DB.prepare(
    'SELECT session_at, position, slug, weight_kg, reps, sets_completed ' +
    'FROM session_entries ORDER BY session_at, position'
  ),
  env.DB.prepare(
    'SELECT slug, location, outcome, at FROM outcomes ORDER BY slug, at DESC'
  ),
  env.DB.prepare('SELECT slug, location, kg FROM working_weights'),
  env.DB.prepare('SELECT last_worked_out_at, last_location FROM meta WHERE id = 1'),
]);
```

### `POST /api/sessions` — upsert one session + its entries

Body (matches `SessionRecord`, `storage.ts:31`):
```json
{
  "at": 1716290000000,
  "location": "gym",
  "completedCount": 5,
  "removedCount": 0,
  "entries": [
    { "slug": "goblet-squat", "weightKg": 22.5, "reps": 8, "setsCompleted": 3 }
  ]
}
```

Status: 201 created, 200 if it overwrote (idempotent retry). Returns the canonical record.

Query (batch — D1 batches are atomic):
```ts
await env.DB.batch([
  env.DB.prepare(
    'INSERT INTO sessions (at, location, completed_count, removed_count) ' +
    'VALUES (?1, ?2, ?3, ?4) ' +
    'ON CONFLICT(at) DO UPDATE SET ' +
    '  location = excluded.location, ' +
    '  completed_count = excluded.completed_count, ' +
    '  removed_count = excluded.removed_count'
  ).bind(at, location, completedCount, removedCount),
  env.DB.prepare('DELETE FROM session_entries WHERE session_at = ?1').bind(at),
  ...entries.map((e, i) =>
    env.DB.prepare(
      'INSERT INTO session_entries ' +
      '(session_at, position, slug, weight_kg, reps, sets_completed) ' +
      'VALUES (?1, ?2, ?3, ?4, ?5, ?6)'
    ).bind(at, i, e.slug, e.weightKg ?? null, e.reps, e.setsCompleted ?? null)
  ),
]);
```

The `DELETE` + re-insert dance avoids row-by-row diffing of entries on retry. D1 free caps bound parameters at 100/query, but each entry is its own statement so we're never near it.

Assumption: `session_entries` rows are immutable post-write — the client only writes them once at session end (`storage.ts:145`) with no editing UI. If a future feature edits historical entries, this DELETE+reinsert pattern becomes destructive (it'd race with concurrent edits and clobber unrelated writes). Revisit the strategy then; today it's safe.

### `DELETE /api/sessions/:at` — remove one history row

Mirrors `deleteSessionRecord` (`storage.ts:162`), called from `HomeHistory.svelte:48`.

Path: `:at` is the millisecond epoch primary key.
Status: 204 on success, 204 on idempotent retry (missing row is not an error — matches the client-side no-op behavior).

Query:
```sql
DELETE FROM sessions WHERE at = ?1
```
`session_entries` rows go with it via `ON DELETE CASCADE` (§1 schema).

### `POST /api/outcomes` — append one outcome

Body (matches `StoredOutcome`, `storage.ts:15` + slug):
```json
{ "slug": "goblet-squat", "location": "gym", "outcome": "progress", "at": 1716290000000 }
```

Status: 201, or 200 on idempotent retry.

Query:
```sql
INSERT INTO outcomes (slug, location, at, outcome) VALUES (?1, ?2, ?3, ?4)
ON CONFLICT(slug, location, at) DO UPDATE SET outcome = excluded.outcome
```

### `PUT /api/working-weight/:slug/:location` — upsert

Path: `:location` is `gym` or `home`.
Body:
```json
{ "kg": 22.5 }
```
Status: 200.

Query:
```sql
INSERT INTO working_weights (slug, location, kg, updated_at)
VALUES (?1, ?2, ?3, ?4)
ON CONFLICT(slug, location) DO UPDATE SET
  kg = excluded.kg,
  updated_at = excluded.updated_at
```

### `PUT /api/meta` — partial update of the singleton meta row

Body (any subset):
```json
{ "lastWorkedOutAt": 1716290000000, "lastLocation": "gym" }
```
Status: 200.

Query (one statement, build the `SET` clause from the keys present in the body):
```sql
-- Example for both keys present:
UPDATE meta
SET last_worked_out_at = ?1,
    last_location      = ?2
WHERE id = 1
```
The meta row is seeded at migration time, so `UPDATE` is always sufficient — no upsert needed.

Each handler uses `@hono/zod-validator`:
```ts
app.post('/api/sessions', zValidator('json', sessionSchema), async (c) => {
  const body = c.req.valid('json');
  …
});
```

---

## 3. Auth + CORS + `wrangler.toml`

### Middleware order

CORS first (so the preflight `OPTIONS` doesn't get rejected by basic-auth), then basic-auth, then routes:

```ts
app.use('/api/*', (c, next) =>
  cors({
    origin: c.env.CORS_ORIGIN,
    allowMethods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
    allowHeaders: ['Authorization', 'Content-Type'],
    maxAge: 600,
  })(c, next)
);

// Note: no `credentials: true`. Basic auth travels in the `Authorization`
// header, not a cookie. Setting credentials:true would force the client to
// `fetch(..., { credentials: 'include' })` and reject wildcard origins —
// load-bearing in a way that'd silently break if `origin` is ever widened.

app.use('/api/*', (c, next) =>
  basicAuth({
    verifyUser: (user, pass, ctx) =>
      user === ctx.env.AUTH_USER && pass === ctx.env.AUTH_PASS,
  })(c, next)
);
```

The `verifyUser` callback is the only way to read bindings — Hono's docs show string args for `username`/`password`, but those are evaluated at app-construction time when `c.env` isn't available yet.

### `worker/wrangler.toml`

```toml
name = "gym-api"
main = "src/index.ts"
compatibility_date = "2026-05-23"

[observability]
enabled = true

[[d1_databases]]
binding = "DB"
database_name = "gym"
database_id = "REPLACE_AFTER_wrangler_d1_create_gym"
migrations_dir = "migrations"

[vars]
# Set CORS_ORIGIN to the literal Pages URL once you know it.
CORS_ORIGIN = "https://gym-XYZXYZ.pages.dev"

# Secrets — set via wrangler, NOT in this file:
#   wrangler secret put AUTH_USER
#   wrangler secret put AUTH_PASS
```

### Worker env type

```ts
type Env = {
  DB: D1Database;
  AUTH_USER: string;
  AUTH_PASS: string;
  CORS_ORIGIN: string;
};
const app = new Hono<{ Bindings: Env }>();
```

### Free-tier headroom

100k Workers requests/day. Realistic envelope: one `GET /api/state` per app focus (iOS PWAs refocus often — call it 20–50/day in an active week), plus a `PUT /api/meta` on every location toggle and `setLastWorkedOutAt`, plus session/outcome/working-weight writes during a workout. A heavy day is on the order of a few hundred requests, not tens of thousands. 50 D1 queries/invocation, `GET /api/state` uses 5. 500 MB D1, we'll use <1 MB. Nothing close to a limit.

---

## 4. Client integration

### New file: `src/lib/sync.ts`

Sits between `storage.ts` and the Worker. Owns the pending-op queue (see §5). Re-exports nothing — `storage.ts` calls into it.

Top-of-file comment to anchor future work:
```ts
// Sync model: localStorage is authoritative; we push-only, never pull after bootstrap.
// For multi-device, invert to server-authoritative with pull-on-focus — see BACKEND.md §8.
```

### Wrapping `src/lib/storage.ts`

Add a fire-and-forget call after the localStorage write succeeds. Specifically:

| `storage.ts` function | Sync call |
|---|---|
| `appendSessionRecord` (`storage.ts:145`) | `sync.pushSession(record)` |
| `restoreSessionRecord` (`storage.ts:175`) | `sync.pushSession(record)` (same upsert) |
| `appendOutcome` (`storage.ts:284`) | `sync.pushOutcome({slug, location, outcome, at})` |
| `setWorkingWeight` (`storage.ts:235`) | `sync.pushWorkingWeight(slug, location, kg)` |
| `setLastWorkedOutAt` (`storage.ts:53`) | `sync.pushMeta({lastWorkedOutAt})` |
| `setLastLocation` (`storage.ts:76`) | `sync.pushMeta({lastLocation})` |
| `deleteSessionRecord` (`storage.ts:162`) | `sync.pushDeleteSession(at)` |

The pattern: localStorage write is sync and authoritative for UX. The sync call is a non-awaited `void sync.push…()` that enqueues and best-effort flushes.

### Client config: API base URL and credentials

Build-time via Astro's `import.meta.env`. Three vars:

- `PUBLIC_API_BASE` — `https://gym-api.<account>.workers.dev`
- `PUBLIC_API_USER` — `ben`
- `PUBLIC_API_PASS` — the password

Set in Cloudflare Pages project settings → Environment variables (Production). Same vars in the local `.env` for `pnpm dev` (alongside `SITE_URL` and `BASE_PATH`). The `PUBLIC_` prefix is what Astro requires to expose at build time — `SITE_URL` and `BASE_PATH` don't need it because they're consumed in `astro.config.mjs` (Node context), not client code.

Credentials are baked into the bundle. This is acceptable given the threat model (path-token already gates discovery), but worth a comment in the README and a flag in Open Questions §8.

### Bootstrap: GET /api/state on first install

Run once on first PWA launch on a new device, only if `getSessionHistory()` returns empty. If localStorage already has data, do not pull — current device is authoritative. (This punts cross-device sync; user said that's a future-scope concern.)

**Ordering matters**: on every app load, drain `gym:syncQueue` *before* the bootstrap check. The risk case is a device whose `gym:sessionHistory` got cleared (Safari purge of "unused" PWA storage, quota error, manual clear) while the queue still has pending writes from before. If bootstrap runs first, it pulls server state that doesn't yet include those writes — then the flush hits the server with the queue's contents, but the *displayed* history for that load was the stale pull. Flush-first guarantees the server reflects everything the client knows about before bootstrap reads it back. The ordering is: (1) flush pending queue, (2) check `getSessionHistory()`, (3) bootstrap only if empty.

---

## 5. Online/offline reconciliation

### Pending queue

`sync.ts` owns a queue stored at localStorage key `gym:syncQueue`. Shape:

```ts
type PendingOp =
  | { kind: 'session'; record: SessionRecord }
  | { kind: 'deleteSession'; at: number }
  | { kind: 'outcome'; slug: string; location: Location; outcome: Outcome; at: number }
  | { kind: 'workingWeight'; slug: string; location: Location; kg: number }
  | { kind: 'meta'; patch: Partial<{ lastWorkedOutAt: number; lastLocation: Location }> };
```

### Flush

`flush()` processes FIFO. On a failed request (network error, 5xx, 401), stop — leave the rest in the queue. On 2xx, drop from the head and continue. Triggers:

1. Immediately after `enqueue()`.
2. On `window.addEventListener('online', flush)`.
3. On app load (module-init side effect).

No exponential backoff needed at single-user scale — let the next event trigger the retry.

### Idempotency keys (the load-bearing part)

Every write op has a deterministic natural key matching a primary key in D1:

| Op | Natural key | Server collision behavior |
|---|---|---|
| session | `at` | `ON CONFLICT(at) DO UPDATE` |
| deleteSession | `at` | `DELETE WHERE at = ?` is idempotent |
| outcome | `(slug, location, at)` | `ON CONFLICT(...) DO UPDATE` (no-op overwrite of outcome value) |
| workingWeight | `(slug, location)` | `ON CONFLICT(...) DO UPDATE` |
| meta | singleton row | `UPDATE meta SET ... WHERE id = 1` is idempotent |

A retried POST never double-inserts. A POST that succeeds on the server but loses its response (network blip after the write) gets re-sent on next flush and the server processes it as a no-op — same row, same data.

### Queue cap

Cap at 1000 ops. If exceeded (extreme outage), drop oldest and log a console warning. Won't happen in practice but prevents unbounded localStorage growth.

### Clock skew and `at`

`at` is a client-generated `Date.now()` and the PK of `sessions`. iOS devices get NTP nudges in the background; DST and timezone changes can shift the wall clock too. Two consequences worth being explicit about:

1. **`at` is a row identity, not an ordering signal.** Client clock going backward could in principle let a new write reuse an `at` already in D1. In single-user practice the window is minutes-to-hours apart, so a collision is vanishingly unlikely — but if it ever happens, `ON CONFLICT DO UPDATE` overwrites the existing row, which is the wrong outcome (silent data replacement). The mitigation is to never *rely* on `at` for "which session is latest" on the server.

2. **Use server `created_at` for "latest".** §1 already has `sessions.created_at` defaulted to `unixepoch('subsec') * 1000`. Any server-side "latest session" logic should sort by `created_at DESC`, not `at`. The client can keep using `at` for its own ordering (it's all from the same clock there).

`lastWorkedOutAt` in `meta` is similar — it's a client timestamp, and is only used for client-side "days since" display (`storage.ts:63`). No server logic should depend on its monotonicity.

---

## 6. Deploy / project structure

### Repo layout: sibling `worker/` directory

```
gym/
├── astro.config.mjs
├── package.json              # existing
├── src/                      # existing Astro/Svelte
└── worker/                   # NEW
    ├── package.json          # hono, zod, @hono/zod-validator, wrangler, @cloudflare/workers-types
    ├── tsconfig.json
    ├── wrangler.toml
    ├── migrations/
    │   └── 0001_init.sql
    └── src/
        ├── index.ts          # Hono app
        └── schemas.ts        # Zod request/response schemas
```

Why not a pnpm workspace? The worker has zero overlap with the Astro deps (no Vite, no Astro, no Svelte). A workspace adds `pnpm-workspace.yaml` and indirection without sharing anything. Sibling directories with separate `package.json` files is the simplest split.

Top-level convenience scripts (in root `package.json`):
- `pnpm dev:worker` → `pnpm --dir worker dev`
- `pnpm deploy:worker` → `pnpm --dir worker deploy`
- `pnpm dev:all` → optional concurrently runner

### Pages config (Cloudflare dashboard, one-time)

- Framework preset: **Astro**
- Build command: `pnpm build`
- Build output directory: `dist`
- Root directory: `/` (Astro app is at repo root)
- `NODE_VERSION` env var: `20`
- Production env vars: `PUBLIC_API_BASE`, `PUBLIC_API_USER`, `PUBLIC_API_PASS`

The `*.pages.dev` subdomain is derived from the Pages project name. Pick something obscure when creating the project — e.g. `gym-9f3a` — since that URL is functionally a secret in the path-token threat model.

### Local dev

```bash
# one-time
cd worker
pnpm i
wrangler d1 create gym                # plug ID into wrangler.toml
wrangler d1 migrations apply gym --local

# day-to-day
pnpm dev                              # wrangler dev — local D1, http://localhost:8787
```

In the gym repo root, `.env` (already gitignored, alongside the existing `SITE_URL` and `BASE_PATH`):
```
PUBLIC_API_BASE=http://localhost:8787
PUBLIC_API_USER=dev
PUBLIC_API_PASS=dev
```
And in `worker/.dev.vars` (wrangler's local secrets file):
```
AUTH_USER=dev
AUTH_PASS=dev
```

### Backup

Free-tier D1 already gives **7-day Time Travel PITR** automatically — restore to any minute within a 7-day window. That's the baseline.

Layer on a weekly explicit dump from the dev machine:
```
wrangler d1 export gym --remote --output gym-$(date +%F).sql
```
Commit to a private repo or stash in iCloud. Don't bother automating — single-user, low-frequency.

---

## 7. README rewrite

### Delete

- The entire `## Deploy` section, lines 36–137 — Caddyfile setup, systemd, basic-auth hash, Caddyfile snippet.
- `### Verify after deploy`, lines 138–159 — the `curl` checks.
- Troubleshooting items that reference Caddy and the droplet, especially the "Rotated the path token?" item, line 176.
- The path-token rotation guidance in `### One-time setup` is still relevant but moves into the Pages section. `BASE_PATH` already lives in `.env` (and Pages env vars in production), so rotation is an env-var change + redeploy — no code edit, no Caddyfile edit.

### Add

A new `## Deploy` with three subsections:

1. **`### Cloudflare Pages (frontend)`** — `wrangler pages deploy dist` *or* hooking the repo to a Pages project. List the env vars (`PUBLIC_API_BASE`, `PUBLIC_API_USER`, `PUBLIC_API_PASS`, `NODE_VERSION`).
2. **`### Cloudflare Workers + D1 (backend)`** — `wrangler d1 create gym`, plug ID into `wrangler.toml`, `wrangler d1 migrations apply gym --remote`, `wrangler secret put AUTH_USER`, `wrangler secret put AUTH_PASS`, `wrangler deploy`.
3. **`### Backup`** — Time Travel is automatic, plus a one-line cron for `wrangler d1 export`.

A new `## Secrets and CORS` short section explaining where the password lives (Workers secret + Pages env var must match) and that `CORS_ORIGIN` in `wrangler.toml` must equal the Pages URL exactly.

### Keep with edits

- `## iOS install` (lines 161–168) — swap the example URL from `https://gym.rocketzip.com.au/g-PATHTOKEN/` to `https://gym-XYZXYZ.pages.dev/g-PATHTOKEN/`. The flow is identical; the basic-auth Safari prompt at first install is now gone (Pages is path-token-only), but the API will prompt for credentials on the first sync — note this.
- `## Repo layout` (lines 178–209) — add the `worker/` subtree.
- `## Develop` (lines 7–18) — add `pnpm --dir worker dev` and `wrangler d1 migrations apply gym --local`.

---

## 8. Resolved questions

All open questions resolved. Decisions captured here for traceability; body sections above reflect them.

- **`DELETE /api/sessions/:at`** — Add the endpoint. `HomeHistory.svelte:48` calls `deleteSessionRecord`. Folded into §2; pending-op kind added in §5.
- **Credentials baked into the JS bundle** — Bundle `PUBLIC_API_PASS`. Acceptable under the path-token threat model — same effective exposure as today. README notes it (§7).
- **Pages-shell access control** — Accept the asymmetry. Path token + non-indexed `pages.dev` URL is the same floor we had against drive-by crawlers, and `_middleware.ts` basic-auth would re-introduce the password prompt at every install and break the tap-and-go PWA install.
- **Working-weight history** — Latest-only. Session entries already give per-workout weight history; a separate `working_weights_history` table is redundant. Schema stays as in §1.
- **`compatibility_date`** — Pin to `2026-05-23` (today). Reflected in §3 `wrangler.toml`.
- **Outcome retention cap** — Server stays unbounded. Client trims to 10/slug for display (`storage.ts:10`); server retains full history. Storage cost is negligible (≈KB over decades) and keeps long-term trend analysis open.
- **Future cross-device sync** — Out of scope. `src/lib/sync.ts` gets a top-of-file comment (shown in §4) flagging the inversion required if a second device ever joins. No code change needed beyond that comment.

---

## 9. Execution phases

This plan is too large for one session. Six phases below, each shaped to be a single commit on a feature branch, each ending at a verifiable state. Each phase lists what it draws from in earlier sections so you don't need to re-read the whole doc.

**Nothing is currently deployed.** The README describes a Caddy/droplet setup that was planned but never executed. There's no production to preserve, no cutover, no rollback constraint — phases can run linearly and the first real deploy is phase 4.

### Phase 1 — Worker scaffold + D1 schema

**Goal**: An empty Hono app running locally against a local D1, returning `200 {}` from `GET /api/state`. No real handlers yet.

**Scope** (from earlier sections):
- §6 repo layout: create `worker/` as sibling to Astro.
- §1: write `worker/migrations/0001_init.sql`.
- §3 `wrangler.toml`: skeleton with `compatibility_date = "2026-05-23"`, D1 binding placeholder.

**Deliverables**:
- `worker/package.json`, `worker/tsconfig.json`, `worker/wrangler.toml`, `worker/src/index.ts` (placeholder), `worker/migrations/0001_init.sql`.
- Root `package.json` gains `dev:worker` / `deploy:worker` convenience scripts.

**Local setup steps**:
```
cd worker && pnpm i
wrangler d1 create gym                   # paste ID into wrangler.toml
wrangler d1 migrations apply gym --local
pnpm dev                                 # wrangler dev on :8787
```

**Verify**:
- `curl http://localhost:8787/api/state` → `200 {}`.
- `wrangler d1 execute gym --local --command "SELECT name FROM sqlite_master WHERE type='table'"` lists all five tables.

**Out of scope**: no auth, no real handlers, no client wiring, no remote deploy.

**Commit**: `feat(backend): scaffold worker and D1 schema`

---

### Phase 2 — Endpoints, validation, auth, CORS

**Goal**: All six API endpoints implemented and exercised against local D1. Basic auth and CORS middleware in place.

**Scope**:
- §2: all six endpoint handlers (`GET /api/state`, `POST /api/sessions`, `DELETE /api/sessions/:at`, `POST /api/outcomes`, `PUT /api/working-weight/:slug/:location`, `PUT /api/meta`).
- §1 schema reshaping for `GET /api/state` response.
- §3: CORS + basic-auth middleware (without `credentials: true`), env type.

**Deliverables**:
- `worker/src/schemas.ts` (Zod request schemas).
- `worker/src/index.ts` with all handlers.
- `worker/.dev.vars` with local `AUTH_USER=dev`, `AUTH_PASS=dev`.

**Verify** (against `pnpm dev`):
- `curl -u dev:dev http://localhost:8787/api/state` returns the empty shape from §2.
- `curl -u dev:dev -X POST -H "Content-Type: application/json" -d '{...}' http://localhost:8787/api/sessions` inserts; second call with same `at` is idempotent.
- `curl -u dev:dev -X DELETE http://localhost:8787/api/sessions/<at>` returns 204; repeat returns 204.
- `curl -u wrong:wrong http://localhost:8787/api/state` returns 401.
- Optional: write a `worker/src/index.test.ts` with vitest + miniflare hitting the handlers directly.

**Out of scope**: client integration, remote deploy, Pages.

**Commit**: `feat(backend): implement API endpoints with auth and CORS`

---

### Phase 3 — Remote backend deploy

**Goal**: Backend live at `https://gym-api.<account>.workers.dev` with real secrets. No frontend changes yet.

**Scope**:
- §6 deploy commands.
- §3 `wrangler.toml` `CORS_ORIGIN` left as a placeholder for now (e.g. `https://placeholder.pages.dev`); set to the real Pages URL in phase 4 once the Pages project exists.

**Steps**:
```
wrangler d1 create gym                                # remote
wrangler d1 migrations apply gym --remote
wrangler secret put AUTH_USER
wrangler secret put AUTH_PASS
wrangler deploy
```

**Verify**:
- `curl -u $USER:$PASS https://gym-api.<account>.workers.dev/api/state` returns the empty payload.
- Wrangler dashboard shows the deployment, D1 binding, observability on.
- Cloudflare D1 dashboard shows the `gym` database with five tables.

**Out of scope**: client wiring, Pages.

**Commit**: `chore(backend): wire wrangler.toml with deployed D1 id` (small — mostly the resolved `database_id`).

---

### Phase 4 — Client sync layer

**Goal**: Local dev frontend writes to the deployed worker (or local wrangler) via the pending-op queue. Existing Caddy-served PWA in production is unaffected.

**Scope**:
- §4 client integration table (wire every `storage.ts` writer to a `sync.push*` call).
- §5 entire reconciliation design (queue, flush, idempotency).
- The flush-before-bootstrap ordering from §4.
- The `src/lib/sync.ts` top-of-file comment from §4.

**Deliverables**:
- `src/lib/sync.ts` with `PendingOp` union, `enqueue`, `flush`, online listener, bootstrap helper.
- Edits to `src/lib/storage.ts` adding fire-and-forget `sync.push*` calls after each write.
- `src/lib/sync.test.ts` covering: queue idempotency on retry, flush halts on first failure, bootstrap-empty pulls, bootstrap-non-empty skips, flush-before-bootstrap ordering.
- `.env` / `.env.example` additions for `PUBLIC_API_BASE`, `PUBLIC_API_USER`, `PUBLIC_API_PASS`.

**Verify**:
- Run frontend locally against deployed worker: `pnpm dev` → complete a workout → confirm rows appear via `wrangler d1 execute gym --remote --command "SELECT * FROM sessions"`.
- Toggle airplane mode mid-workout, finish session offline, re-enable network → confirm queue drains and rows land.
- Delete a history row → confirm `DELETE` reaches D1.
- Existing localStorage flows remain intact (the sync calls are fire-and-forget; failures must not block UX).

**Out of scope**: deploying the frontend to Pages, README rewrite.

**Commit**: `feat(sync): push localStorage writes to worker backend`

---

### Phase 5 — Pages first deploy

**Goal**: First-ever production deploy of the frontend. PWA served from `https://gym-XYZXYZ.pages.dev/g-PATHTOKEN/`. iOS PWA install works end-to-end against the deployed worker.

**Scope**:
- §6 Pages config.
- Update §3 `CORS_ORIGIN` from its phase-3 placeholder to the real Pages URL and redeploy the worker.
- Smoke test the install flow (§7 "iOS install" notes).

**Steps**:
1. Create Pages project on Cloudflare dashboard, pick obscure name (e.g. `gym-9f3a`).
2. Set production env vars: `PUBLIC_API_BASE`, `PUBLIC_API_USER`, `PUBLIC_API_PASS`, `NODE_VERSION=20`, and the existing `SITE_URL` / `BASE_PATH` Astro needs.
3. Connect git or run `wrangler pages deploy dist`.
4. Update `worker/wrangler.toml` `CORS_ORIGIN` to the Pages URL; `wrangler deploy`.
5. Install the PWA on iOS from the Pages URL; complete a workout end-to-end.

**Verify**:
- Path-token URL loads; bare-root path returns 404 (Astro `BASE_PATH` already handles this).
- PWA installs without an auth prompt (path-token only).
- First write triggers an `Authorization` header on the API call (check Network tab) and the row appears in D1.
- A pre-existing CORS misconfiguration would show as a browser console error — none expected since `CORS_ORIGIN` now matches.

**Out of scope**: README rewrite.

**Commit**: usually just config — possibly no code commit if everything is dashboard-driven. If `wrangler.toml` changes, `chore(deploy): set CORS_ORIGIN to pages url`.

---

### Phase 6 — README rewrite

**Goal**: Documentation matches reality. The aspirational Caddy/droplet section that never shipped is replaced with the deploy steps that actually work.

**Scope**:
- §7 README rewrite. Note: since the Caddy deploy never happened, the "delete" list in §7 is really "delete content that documented a path we never took" — no nostalgia required.

**Deliverables**:
- README edits per §7 delete / add / keep-with-edits lists.
- A `Backup` section with the `wrangler d1 export` command.

**Verify**:
- A fresh reader can follow the README to set up a local dev environment and deploy to Pages + Workers from scratch.

**Commit**: `docs: update README for cloudflare deploy`

---

### Phase summary

| # | Phase | Touches | Reversible? |
|---|---|---|---|
| 1 | Worker scaffold + schema | `worker/` (new) | Yes — local only |
| 2 | Endpoints + middleware | `worker/src/`, `worker/.dev.vars` | Yes — local only |
| 3 | Backend deploy | Cloudflare account state | Yes — `wrangler delete` |
| 4 | Client sync layer | `src/lib/sync.ts`, `src/lib/storage.ts`, `.env` | Yes — revert the commit |
| 5 | Pages first deploy | Cloudflare Pages, `CORS_ORIGIN` | Yes — `wrangler pages project delete` |
| 6 | README rewrite | `README.md` | Yes — docs only |

Each phase is independently committable. Since nothing is currently in production, every phase is fully reversible: failures stop forward progress but don't break anything for users.
