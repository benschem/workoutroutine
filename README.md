# Gym

Personal, single-user gym session PWA. Open the app, follow the cues, leave the gym. ADHD-tuned: no friction between "tap icon" and "first set."

See [`BRIEF.md`](./BRIEF.md) for the spec, [`PLAN.md`](./PLAN.md) for the frontend implementation plan, and [`BACKEND.md`](./BACKEND.md) for the Workers + D1 sync backend.

## Develop

```sh
pnpm install
cp .env.example .env                                # then fill in the values below
pnpm dev                                            # frontend → http://localhost:4321<BASE_PATH>
pnpm test                                           # vitest
pnpm check                                          # astro check
pnpm build                                          # → dist/<BASE_PATH>/
pnpm preview                                        # serve the built dist/

pnpm --dir worker install                           # one-time, for the API worker
pnpm --dir worker exec wrangler d1 migrations apply gym --local
pnpm dev:worker                                     # wrangler dev → http://localhost:8787
```

`.env` (gitignored) holds `SITE_URL`, `BASE_PATH`, and the basic-auth creds the client uses to talk to the worker. If `BASE_PATH` is unset, dev defaults to `/` for convenience; in production it's the obscure token (e.g. `/g-a3f2c91b/`). The bare root returns 404 in production — that's intentional, see _Access control_ below.

The worker's local secrets live in `worker/.dev.vars` (also gitignored). For local dev, point `PUBLIC_API_BASE` at `http://localhost:8787` and use whatever you set as `AUTH_USER` / `AUTH_PASS` in `.dev.vars`.

## What's in the box

- **Astro 5** static site + a single **Svelte 5** island (`TimerScreen.svelte`) for the active session.
- **TypeScript** throughout, strict mode.
- **PWA** via `@vite-pwa/astro` (Workbox generateSW, `registerType: 'prompt'` so the SW never auto-swaps mid-session). Everything bundled and precached — no runtime fetching.
- **Self-hosted fonts**: Space Grotesk (UI) and JetBrains Mono (countdown). Variable woff2, precached.
- **Event-sourced session log** in `localStorage` so a crashed or backgrounded session resumes correctly from the right phase.
- **Wake lock + audio + haptic cues**.
- **Cloudflare Workers + D1 backend** (in `worker/`) syncs every localStorage write through a fire-and-forget queue. localStorage stays authoritative — the worker is a push-only mirror so offline workouts keep working.

## Filling in stub content

The data lives in [`src/data/session.ts`](./src/data/session.ts). Every exercise has a `description`, `tips[]`, and `thingsToAvoid[]` field stubbed with a `TODO:` prefix — replace those strings to fill in real copy. The `// TODO` callout styling in `global.css` highlights any stub that hasn't been filled in yet so you can spot what's missing on the show pages.

To add images: drop a file into `public/photos/` or `public/gifs/` and set `photo: 'photos/foo.jpg'` (path is relative to the base) on the matching exercise. The show pages render a tinted placeholder at the final aspect ratio when missing, so layout doesn't shift when the real asset lands.

## Deploy

Two pieces deploy independently: the static frontend to Cloudflare Pages, the API + database to Cloudflare Workers + D1. Each is reversible on its own.

### Cloudflare Pages (frontend)

1. **Pick a fresh path token**. The bare `*.pages.dev` URL has no auth — only obscurity. The path token is what's actually guarding the app from drive-by access.

   ```sh
   openssl rand -hex 6
   ```

   Set `BASE_PATH` in `.env` to `/g-<that token>/` (leading and trailing slash required). Astro reads `BASE_PATH` and nests the build under it (see `astro.config.mjs` `outDir`), so `dist/` ends up containing only `dist/<BASE_PATH>/...`. The bare-root URL gets a natural 404 from Pages.

2. **Set `SITE_URL`** in `.env` to the production URL — e.g. `https://gym-XYZXYZ.pages.dev` once you've created the Pages project below. It's used for the PWA manifest and absolute links.

3. **Set the client-side worker creds** in `.env`:

   ```sh
   PUBLIC_API_BASE=https://gym-api.<account>.workers.dev
   PUBLIC_API_USER=<must match the worker's AUTH_USER secret>
   PUBLIC_API_PASS=<must match the worker's AUTH_PASS secret>
   ```

   These are `PUBLIC_*` because Astro bakes them into the client bundle at build time. That's acceptable under the threat model — the path token already gates discovery — but it does mean rotating the password requires a rebuild + redeploy. See _Secrets and CORS_ below.

4. **Create the Pages project** (one-time). Pick an obscure project name; the resulting `<name>.pages.dev` subdomain is functionally a secret:

   ```sh
   pnpm --dir worker exec wrangler pages project create <obscure-name> --production-branch=main
   ```

5. **Deploy**:

   ```sh
   pnpm build
   pnpm deploy:pages
   ```

   `deploy:pages` reads the root `wrangler.toml` (which sets `pages_build_output_dir = "./dist"`) and uploads to the project named there. Rotate the path token by editing `.env`, rebuilding, redeploying, and re-pinning the home-screen icon — no code changes needed.

### Cloudflare Workers + D1 (backend)

The worker lives in `worker/`. It runs Hono + Zod, talks to D1, and is gated by HTTP basic auth + a CORS allowlist.

1. **Create the D1 database** (one-time):

   ```sh
   cd worker
   pnpm install
   pnpm exec wrangler d1 create gym
   ```

   Paste the returned `database_id` into `worker/wrangler.toml`.

2. **Apply migrations**:

   ```sh
   pnpm exec wrangler d1 migrations apply gym --local    # for `wrangler dev`
   pnpm exec wrangler d1 migrations apply gym --remote   # for production
   ```

3. **Set the auth secrets** on the deployed worker:

   ```sh
   pnpm exec wrangler secret put AUTH_USER
   pnpm exec wrangler secret put AUTH_PASS
   ```

   These must match the `PUBLIC_API_USER` / `PUBLIC_API_PASS` baked into the Pages bundle.

4. **Set `CORS_ORIGIN`** in `worker/wrangler.toml` to the exact Pages production URL (`https://<name>.pages.dev`). Preview deployments are intentionally not allowlisted — only the production alias.

5. **Deploy**:

   ```sh
   pnpm --dir worker deploy        # or: cd worker && pnpm deploy
   ```

   The deploy output prints the worker URL (e.g. `https://gym-api.<account>.workers.dev`) — copy it back into `PUBLIC_API_BASE` if it's the first deploy.

### Backup

D1 free tier gives **Time Travel PITR** — any minute within the last 7 days can be restored from the dashboard. Sufficient as the baseline.

For longer-term snapshots, dump weekly from the dev machine and stash somewhere private:

```sh
pnpm --dir worker exec wrangler d1 export gym --remote --output gym-$(date +%F).sql
```

Single-user, low frequency — no need to automate. Cron it if you'd like:

```sh
0 9 * * 0  cd ~/code/gym/worker && pnpm exec wrangler d1 export gym --remote --output ~/Backups/gym-$(date +\%F).sql
```

## Secrets and CORS

Three values that have to agree across the two deploys:

| Value | Frontend (`.env` / Pages bundle) | Worker |
|---|---|---|
| Basic-auth username | `PUBLIC_API_USER` | `wrangler secret put AUTH_USER` |
| Basic-auth password | `PUBLIC_API_PASS` | `wrangler secret put AUTH_PASS` |
| Worker URL | `PUBLIC_API_BASE` | the printed `workers.dev` URL |
| Pages URL | the deployed `<name>.pages.dev` | `CORS_ORIGIN` in `worker/wrangler.toml` |

Rotation requires both sides to be redeployed in the same session. The basic-auth credentials live in the JS bundle, so any rotation requires a `pnpm build && pnpm deploy:pages` to take effect — there's no way to rotate the password "silently" on the worker without breaking every previously-installed PWA.

`CORS_ORIGIN` must equal the production Pages URL **exactly** (scheme + host, no trailing slash, no path). A mismatch silently strips the `Access-Control-Allow-Origin` header from preflight responses and the browser blocks every API call.

## Access control

The threat model is "keep drive-by traffic and crawlers out," not "keep a determined attacker out." Layers:

- Bare `*.pages.dev` URL → 404 (Astro builds into `dist/<BASE_PATH>/`, so no `index.html` exists at root).
- Path token (`BASE_PATH`) → the only entry point that returns 200.
- `<meta name="robots" content="noindex, nofollow, noarchive, nosnippet">` on every page.
- API behind HTTP basic auth + `CORS_ORIGIN` allowlist.

If the path token leaks, the static shell is exposed. The API still needs the basic-auth credentials to do anything, and CORS limits where those credentials can be used from. Both are baked into the JS bundle, so once a leak is suspected: rotate the basic-auth password (worker secret + `.env` + redeploy both sides), rotate the path token, and re-pin the home-screen icon.

## iOS install (one-time, per device)

1. Open `https://<your-pages-project>.pages.dev/g-PATHTOKEN/` in **Safari** while online.
2. Wait until the page is fully loaded — the service worker needs to precache everything before you go offline.
3. Tap **Share** → **Add to Home Screen**.
4. Force-quit Safari, tap the home-screen icon — it should open standalone.

There's no basic-auth prompt at install time — Pages serves the shell without auth (path token only). The first time the app tries to sync to the worker, the browser will surface a basic-auth prompt for the API; accept it once and Safari caches the credential.

## Troubleshooting

- **"Sound doesn't play after backgrounding on iOS"** — Web Audio suspends when the app is backgrounded. On return, the `visibilitychange` handler resumes the context; the next cue should play. If silent, tap the play/pause button once to re-engage the audio context.
- **"Wake lock didn't hold"** — iOS requires the page to be visible and standalone for `navigator.wakeLock`. Confirm the app is launched from the home-screen icon, not from Safari's tab.
- **"PWA install didn't precache"** — make sure you visited the app while online before going to the gym. Open DevTools (or Safari's Web Inspector) → Application → Service Workers to confirm the SW is `activated`.
- **Service worker stuck on an old version** — `registerType: 'prompt'` means new SWs wait until all tabs close. Force-quit the app and reopen.
- **"Writes aren't syncing"** — open DevTools → Application → Local Storage and look for `gym:syncQueue`. A non-empty queue means writes are pending. Common causes: `PUBLIC_API_*` mismatch (401 from the worker), wrong `CORS_ORIGIN` (browser blocks the response), or the worker is offline. The queue is FIFO and idempotent — once the underlying issue is fixed, the next online event drains it.
- **Rotated the path token?** — edit `BASE_PATH` in `.env`, `pnpm build`, `pnpm deploy:pages`, re-pin the home-screen icon. The old icon will 404. No worker change needed.

## Repo layout

```
gym/
├── astro.config.mjs          # Astro + Svelte + PWA wiring (reads .env for SITE_URL + BASE_PATH; sets outDir to nest under BASE_PATH)
├── wrangler.toml             # Pages config (project name + pages_build_output_dir)
├── .env.example              # template; copy to .env (gitignored) for real values
├── public/icons/             # placeholder PWA icons (192/512/maskable)
├── public/photos/, gifs/     # exercise assets (drop files in here)
├── src/                      # Astro/Svelte frontend
│   ├── data/session.ts       # workout plan + exercise catalog (single source of truth)
│   ├── fonts/                # self-hosted variable woff2
│   ├── layouts/Base.astro
│   ├── pages/
│   │   ├── index.astro       # home
│   │   ├── start.astro
│   │   ├── session.astro     # mounts the timer island
│   │   ├── routine.astro
│   │   └── done.astro
│   ├── components/
│   │   ├── StartScreen.svelte
│   │   ├── TimerScreen.svelte
│   │   ├── DoneScreen.svelte
│   │   ├── HomeHistory.svelte
│   │   ├── HomeResume.svelte
│   │   ├── PeekSheet.svelte
│   │   ├── RoutineList.svelte
│   │   ├── ExerciseList.svelte
│   │   ├── WorkingWeightEditor.svelte
│   │   ├── ActualSheet.svelte
│   │   ├── DeloadSheet.svelte
│   │   ├── BodyDiagram.svelte
│   │   ├── ResumePrompt.svelte
│   │   └── Toast.svelte
│   ├── lib/
│   │   ├── machine.ts        # pure reducer
│   │   ├── queue.ts          # queue ops
│   │   ├── persistence.ts    # event log + replay
│   │   ├── cues.ts           # audio + haptic + wake lock
│   │   ├── storage.ts        # localStorage (history, outcomes, working weights, meta)
│   │   ├── sync.ts           # push-only queue to the worker (see BACKEND.md §4-5)
│   │   ├── progression.ts    # next-weight suggestion logic
│   │   ├── link.ts           # base-prefix-aware link helper
│   │   └── toast.svelte.ts
│   └── styles/global.css
└── worker/                   # Cloudflare Worker + D1 backend
    ├── wrangler.toml         # Worker config: name, D1 binding, CORS_ORIGIN, compat date
    ├── .dev.vars             # local secrets for `wrangler dev` (gitignored)
    ├── migrations/0001_init.sql
    └── src/
        ├── index.ts          # Hono app + handlers
        └── schemas.ts        # Zod request schemas
```
