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
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
) STRICT;
```

Notes:
- `position` on `session_entries` preserves the order the client writes them in (`storage.ts:36`). `entries` is an ordered array in `SessionRecord`.
- `sets_completed` is `NULL` for full completion, matching the client's omit-on-completion convention (`storage.ts:25-28`).
- `meta.value` is a JSON string — flexible enough to absorb future scalar additions without migrations.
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
  env.DB.prepare('SELECT key, value FROM meta'),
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

### `PUT /api/meta` — partial upsert of meta keys

Body (any subset):
```json
{ "lastWorkedOutAt": 1716290000000, "lastLocation": "gym" }
```
Status: 200.

Query (one statement per provided key, in a batch):
```sql
INSERT INTO meta (key, value) VALUES (?1, ?2)
ON CONFLICT(key) DO UPDATE SET value = excluded.value
```
Values are stored JSON-encoded so we can later add structured meta without schema churn.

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
    allowMethods: ['GET', 'POST', 'PUT', 'OPTIONS'],
    allowHeaders: ['Authorization', 'Content-Type'],
    credentials: true,
    maxAge: 600,
  })(c, next)
);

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
compatibility_date = "2026-05-01"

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

100k Workers requests/day; we'll do <50/day. 50 D1 queries/invocation, `GET /api/state` uses 5. 500 MB D1, we'll use <1 MB. Nothing close to a limit.

---

## 4. Client integration

### New file: `src/lib/sync.ts`

Sits between `storage.ts` and the Worker. Owns the pending-op queue (see §5). Re-exports nothing — `storage.ts` calls into it.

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
| `deleteSessionRecord` (`storage.ts:162`) | **not covered** — see Open Questions |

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

---

## 5. Online/offline reconciliation

### Pending queue

`sync.ts` owns a queue stored at localStorage key `gym:syncQueue`. Shape:

```ts
type PendingOp =
  | { kind: 'session'; record: SessionRecord }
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
| outcome | `(slug, location, at)` | `ON CONFLICT(...) DO UPDATE` (no-op overwrite of outcome value) |
| workingWeight | `(slug, location)` | `ON CONFLICT(...) DO UPDATE` |
| meta | `key` | `ON CONFLICT(key) DO UPDATE` |

A retried POST never double-inserts. A POST that succeeds on the server but loses its response (network blip after the write) gets re-sent on next flush and the server processes it as a no-op — same row, same data.

### Queue cap

Cap at 1000 ops. If exceeded (extreme outage), drop oldest and log a console warning. Won't happen in practice but prevents unbounded localStorage growth.

### Stale `at` problem

If the user changes device clock mid-session, `at` could go backward and a future write could collide with an old session. Single-user, not a real risk — flag and move on.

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

## 8. Open questions (need a decision before implementation)

1. **Pages-shell access control.** With Caddy gone, the static shell (incl. the workout plan in `src/data/session.ts`) is gated only by path-token obscurity — the API is tighter (path + creds), but anyone who learns the Pages URL gets the shell. Options:
   - (a) Accept the asymmetry. Matches the original "obscurity is good enough" intent.
   - (b) Add a `_middleware.ts` Pages Function checking basic-auth against the same creds, so the shell matches the API's bar. Costs a build step (Pages Functions are still on the free tier but inject a runtime).

   My instinct: **(a)** — the path token + a non-indexed pages.dev URL is the same floor we had against drive-by crawlers. (b) re-introduces the password prompt at every install and erodes the "tap-and-go" PWA promise.

2. **Credentials baked into the JS bundle.** `PUBLIC_API_PASS` is part of the build artifact — anyone who can fetch the bundle (i.e. anyone with the path-token URL) can extract the API password. Equivalent to today's threat model, but explicit. Alternative: prompt the user once on first launch and stash in localStorage. Trade-off: breaks zero-friction install. Recommend bundling and moving on.

3. **`DELETE /api/sessions/:at`.** `storage.ts:162` is exposed for history-row deletion. The five endpoints in your spec don't cover it. If the UI uses it, deletes silently diverge between localStorage and D1. Three options:
   - Add a 6th endpoint, `DELETE /api/sessions/:at`. Cleanest.
   - Soft-delete by re-POSTing the session with a sentinel field. Messy.
   - Accept divergence and re-seed from server on next bootstrap. Loses the deletion intent.

   Recommend adding the 6th endpoint.

4. **Working-weight history vs. latest-only.** Current schema stores only the latest `(slug, location)` row. If you'll ever want a progress chart from the working-weight side (independent of session entries, which already give one), add a `working_weights_history` audit table now — additive migrations on D1 are fine but storing only the latest is a deliberate decision worth confirming.

5. **`compatibility_date`.** Pin to a recent stable date (e.g. `2026-05-01`) or to today's date. No functional difference for what we're using; pinning is fine either way.

6. **Outcome retention cap.** Client caps to 10/slug (`storage.ts:10`). Server is unbounded. Practically negligible (single user × ~10 slugs × decades = trivial) but worth a mirror cap if you want symmetric semantics.

7. **Future cross-device sync.** Not in scope. Current "localStorage authoritative, push-only" intentionally doesn't pull updates after bootstrap. If/when a second device joins, the model needs to invert to "server authoritative + pull on app focus." Schema doesn't preclude it; client `sync.ts` would need a pull loop. Worth a one-line code comment so future-you doesn't re-derive this.
