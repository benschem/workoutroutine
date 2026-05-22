# Gym

Personal, single-user gym session PWA. Open the app, follow the cues, leave the gym. ADHD-tuned: no friction between "tap icon" and "first set."

See [`BRIEF.md`](./BRIEF.md) for the spec and [`PLAN.md`](./PLAN.md) for the implementation plan.

## Develop

```sh
pnpm install
cp .env.example .env   # then fill in SITE_URL and BASE_PATH
pnpm dev      # http://localhost:4321<BASE_PATH>
pnpm test     # vitest
pnpm check    # astro check
pnpm build    # → dist/
pnpm preview  # serve the built dist/
```

`.env` (gitignored) holds the deployment URL and obscure path prefix. If `BASE_PATH` is unset, dev defaults to `/` for convenience; in production it's the obscure token (e.g. `/g-a3f2c91b/`). The bare root returns 404 in production — that's intentional, see _Access control_ below.

## What's in the box

- **Astro 5** static site + a single **Svelte 5** island (`TimerScreen.svelte`) for the active session.
- **TypeScript** throughout, strict mode.
- **PWA** via `@vite-pwa/astro` (Workbox generateSW, `registerType: 'prompt'` so the SW never auto-swaps mid-session). Everything bundled and precached — no runtime fetching.
- **Self-hosted fonts**: Space Grotesk (UI) and JetBrains Mono (countdown). Variable woff2, precached.
- **Event-sourced session log** in `localStorage` so a crashed or backgrounded session resumes correctly from the right phase.
- **Wake lock + audio + haptic cues**.

## Filling in stub content

The data lives in [`src/data/session.ts`](./src/data/session.ts). Every exercise has a `description`, `tips[]`, and `thingsToAvoid[]` field stubbed with a `TODO:` prefix — replace those strings to fill in real copy. The `// TODO` callout styling in `global.css` highlights any stub that hasn't been filled in yet so you can spot what's missing on the show pages.

To add images: drop a file into `public/photos/` or `public/gifs/` and set `photo: 'photos/foo.jpg'` (path is relative to the base) on the matching exercise. The show pages render a tinted placeholder at the final aspect ratio when missing, so layout doesn't shift when the real asset lands.

## Deploy

The app is hosted alongside the existing Plausible setup on the same droplet. Build locally, rsync the `dist/`, reload Caddy. Auth and crawler-shielding are handled at the edge; the app itself has no login.

### One-time setup (Caddy)

1. **Pick a fresh path token**:

   ```sh
   openssl rand -hex 6
   ```

   Set `BASE_PATH` in `.env` to `/g-<that token>/` (leading and trailing slash required). Also set `SITE_URL` to the full deployment URL. Rebuild + rsync + re-pin the home-screen icon to rotate later.

2. **Generate a bcrypt password hash**:

   ```sh
   caddy hash-password
   ```

   It prompts for the password and prints a `$2a$14$…` hash. Store this hash somewhere safe (1Password etc.) — you'll paste it into the systemd drop-in below.

3. **Make the hash available to Caddy on the droplet**:

   ```sh
   sudo systemctl edit caddy
   ```

   Add:

   ```
   [Service]
   Environment="GYM_BASIC_AUTH_HASH=$2a$14$replace-with-real-hash"
   ```

   Then:

   ```sh
   sudo systemctl daemon-reload
   sudo systemctl restart caddy
   ```

4. **Add the Caddyfile block** (see below) alongside the existing Plausible block in `/etc/caddy/Caddyfile`. Validate before reload:
   ```sh
   sudo caddy validate --config /etc/caddy/Caddyfile
   sudo caddy reload --config /etc/caddy/Caddyfile
   ```

### Ongoing deploys

```sh
pnpm build
rsync -avz --delete --no-perms --omit-dir-times \
  dist/ ben@droplet:/var/www/gym/dist/
```

No Caddy reload needed unless the Caddyfile itself changes — files are served as-is.

### Caddyfile snippet

Replace `g-PATHTOKEN` with your actual token. Requires `GYM_BASIC_AUTH_HASH` in Caddy's env (step 3 above). The directive is `basic_auth` on Caddy ≥ 2.8; older versions used `basicauth` — adjust if needed.

```caddy
gym.rocketzip.com.au {
    # Public robots.txt — served *outside* basic_auth so well-behaved crawlers
    # see Disallow before they ever get a 401 (401 URLs can still be indexed).
    @robots path /robots.txt
    handle @robots {
        header Content-Type "text/plain; charset=utf-8"
        respond "User-agent: *\nDisallow: /\n" 200
    }

    # Everything else is behind basic auth.
    handle {
        basic_auth {
            ben {env.GYM_BASIC_AUTH_HASH}
        }

        root * /var/www/gym/dist
        encode zstd gzip

        # Belt-and-braces noindex on every response (incl. 401s).
        header X-Robots-Tag "noindex, nofollow, noarchive, nosnippet"

        # Auth'd content: keep shared caches out.
        header Cache-Control "private"

        # Service worker + manifest: never cache.
        @sw path /g-PATHTOKEN/sw.js /g-PATHTOKEN/registerSW.js /g-PATHTOKEN/manifest.webmanifest
        header @sw Cache-Control "no-cache, no-store, must-revalidate, private"

        # Hashed immutable assets: long cache, but still private.
        @hashed path_regexp \.[a-f0-9]{8,}\.(js|css|woff2?|png|jpg|webp|avif|svg)$
        header @hashed Cache-Control "private, max-age=31536000, immutable"

        # Entry HTML: revalidate every load.
        header /g-PATHTOKEN/index.html Cache-Control "no-cache, private"

        file_server
    }
}
```

### Verify after deploy

Before installing on the phone:

```sh
# 401 without credentials, X-Robots-Tag present
curl -sI https://gym.rocketzip.com.au/g-PATHTOKEN/

# Still 401 with wrong password
curl -sI -u ben:WRONG https://gym.rocketzip.com.au/g-PATHTOKEN/

# 200 with right password, Cache-Control private + X-Robots-Tag
curl -sI -u ben:RIGHT https://gym.rocketzip.com.au/g-PATHTOKEN/

# Public robots.txt (no auth, 200)
curl -s https://gym.rocketzip.com.au/robots.txt

# Bare root → 404
curl -sI https://gym.rocketzip.com.au/
```

The rendered HTML should also contain `<meta name="robots" content="noindex, nofollow, noarchive, nosnippet">`.

## iOS install (one-time, per device)

1. Open `https://gym.rocketzip.com.au/g-PATHTOKEN/` in **Safari** while online, with the password handy.
2. Accept the basic-auth prompt. Safari may prompt again during service-worker precache — accept those too. Wait until the page is fully loaded.
3. Tap **Share** → **Add to Home Screen**.
4. Force-quit Safari, tap the home-screen icon — it should open standalone without re-prompting for the password.

If the standalone shell ever loses its cached credential (rare), tap the icon while online and re-enter the password. The shell re-caches it.

## Troubleshooting

- **"Sound doesn't play after backgrounding on iOS"** — Web Audio suspends when the app is backgrounded. On return, the `visibilitychange` handler resumes the context; the next cue should play. If silent, tap the play/pause button once to re-engage the audio context.
- **"Wake lock didn't hold"** — iOS requires the page to be visible and standalone for `navigator.wakeLock`. Confirm the app is launched from the home-screen icon, not from Safari's tab.
- **"PWA install didn't precache"** — make sure you visited the app while online before going to the gym. Open DevTools (or Safari's Web Inspector) → Application → Service Workers to confirm the SW is `activated`.
- **Service worker stuck on an old version** — `registerType: 'prompt'` means new SWs wait until all tabs close. Force-quit the app and reopen.
- **Rotated the path token?** — `BASE_PATH` lives in `.env`. After rotation: rebuild, rsync, update the Caddyfile `@sw` and `index.html` matchers to the new token, reload Caddy, then re-pin the home-screen icon on the phone (the old one will 404).

## Repo layout

```
gym/
├── astro.config.mjs          # Astro + Svelte + PWA wiring (reads .env for SITE_URL + BASE_PATH)
├── .env.example              # template; copy to .env (gitignored) for real values
├── public/icons/             # placeholder PWA icons (192/512/maskable)
├── public/photos/, gifs/     # exercise assets (drop files in here)
└── src/
    ├── data/session.ts       # workout plan + 10 exercises (single source of truth)
    ├── fonts/                # self-hosted variable woff2
    ├── layouts/Base.astro
    ├── pages/
    │   ├── index.astro
    │   ├── start.astro
    │   ├── session.astro     # mounts the timer island
    │   ├── done.astro
    │   └── exercise/[slug].astro
    ├── components/
    │   ├── ExerciseList.svelte
    │   ├── StartScreen.svelte
    │   ├── TimerScreen.svelte
    │   ├── PeekSheet.svelte
    │   ├── ResumePrompt.svelte
    │   └── DoneScreen.svelte
    ├── lib/
    │   ├── machine.ts        # pure reducer
    │   ├── queue.ts          # queue ops
    │   ├── persistence.ts    # event log + replay
    │   ├── cues.ts           # audio + haptic + wake lock
    │   ├── storage.ts        # lastWorkedOutAt
    │   └── link.ts           # base-prefix-aware link helper
    └── styles/global.css
```
