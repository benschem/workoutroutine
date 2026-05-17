# Gym Session App — Phase 1 Implementation Plan

## Context

A personal, single-user gym session PWA for the owner's own use at a 24-hour gym. ADHD + ex-gymnast returning to training; the app exists to remove all friction between "open it" and "leave the gym." It runs an opinionated, hardcoded session (5 strength + 5 mobility exercises) with an auto-advancing timer, audio/haptic cues, wake-lock, full offline use, and crash recovery so an interrupted session can be resumed.

The training plan in `BRIEF.md` is fixed input data — this plan does not redesign it. Decisions captured upstream (Tweak screen, Blocked button, peek-as-bottom-sheet, 5s GetReady, event-sourced log for resume) are locked.

**Execution is split into three consecutive parts** so each can run in a fresh Claude Code session without context exhaustion. See the *Execution plan* section below. The architecture, data model, state machine, persistence design, and styling decisions above are shared reference material for all three parts.

## High-level architecture

- **Astro 5** static site + a single **Svelte 5** island (`TimerScreen.svelte`) for the active session.
- **TypeScript** throughout.
- **@vite-pwa/astro** for service worker (Workbox generateSW, `registerType: 'prompt'`) and manifest. No runtime fetching — everything bundled and precached.
- Static `dist/` served by **Caddy** at `gym.rocketzip.com.au` on the existing droplet alongside Plausible. Deploy is `astro build` + `rsync --delete`.
- All session state in a **pure reducer** in `src/lib/machine.ts`. Side effects (audio, haptic, wake lock, visibility listeners) live in the Svelte island and dispatch actions. State is persisted as an **event log** in localStorage so a session can be resumed across app reloads.

## File structure

```
gym/
├── astro.config.mjs            # @astrojs/svelte + @vite-pwa/astro
├── package.json
├── tsconfig.json               # strict, paths alias '@/*' -> 'src/*'
├── README.md                   # dev / build / deploy / Caddyfile
├── .gitignore                  # node_modules, dist, .DS_Store
├── public/
│   ├── icons/                  # 192/512/maskable PWA icons (placeholder SVG/PNG)
│   ├── photos/                 # exercise photos (empty)
│   └── gifs/                   # exercise gifs (empty)
└── src/
    ├── layouts/Base.astro
    ├── pages/
    │   ├── index.astro         # Home
    │   ├── tweak.astro         # Tweak today's session
    │   ├── session.astro       # Timer (mounts TimerScreen island)
    │   ├── done.astro
    │   └── exercise/[slug].astro  # getStaticPaths from data/session.ts
    ├── data/session.ts         # 10 exercises + Session config (single source of truth)
    ├── components/
    │   ├── ExerciseList.svelte # used by home (read-only) + tweak (editable)
    │   ├── TimerScreen.svelte  # the island — owns the ticking loop + side effects
    │   ├── PeekSheet.svelte    # bottom-sheet modal over the timer
    │   ├── ResumePrompt.svelte # gates the timer island on load
    │   └── DoneScreen.svelte
    ├── lib/
    │   ├── machine.ts          # pure reducer (state, action, atMs) -> state
    │   ├── queue.ts            # pure queue ops (shuffle, reorder, remove, block)
    │   ├── persistence.ts      # localStorage event log + replay
    │   ├── cues.ts             # audio (Web Audio + iOS unlock), haptic (Vibration), wake lock
    │   └── storage.ts          # lastWorkedOutAt
    └── styles/global.css       # tokens, dark theme, large type
```

## Data model — `src/data/session.ts`

```ts
export type Pattern =
  | 'squat' | 'hinge' | 'horizontal push' | 'vertical push' | 'pull'
  | 'deep squat position' | 'end-range overhead' | 'hip hinge length'
  | 'spinal segmentation' | 'single-leg stability';

export type Exercise = {
  slug: string;
  name: string;
  block: 'strength' | 'mobility';
  pattern: Pattern;
  sets: number;
  workSeconds: number;
  restSeconds: number;          // between sets of this exercise
  reps?: number;
  description: string;          // stub w/ TODO marker
  tips: string[];
  thingsToAvoid: string[];
  photo?: string;
  gif?: string;
};

export type Session = {
  strength: Exercise[];
  mobility: Exercise[];
  restBetweenExercisesSeconds: { strength: number; mobility: number };
  getReadySeconds: number;       // 5
};
```

The 10 exercises from BRIEF.md are populated with stub descriptions/tips/things-to-avoid clearly marked `TODO`, so the user can fill text and drop images into `public/photos|gifs/` later without code changes.

`session.ts` also exports `exerciseBySlug: Record<string, Exercise>` for O(1) lookup from the reducer's slug-only queue and from show pages.

## Timer state machine — `src/lib/machine.ts`

**Anchor-advance model**: state stores `phaseStartedAt` and `phaseDurationMs` (not `msLeft`). `msLeft` is a *derived selector*. Pause and visibility-during-work *advance `phaseStartedAt` forward* by the gap on resume, instead of maintaining a separate accumulator. One moving anchor, fewer fields, one-line `msLeft`.

```ts
type Phase =
  | { kind: 'getReady' }
  | { kind: 'work';    queueIndex: number; setNumber: number }
  | { kind: 'restSet'; queueIndex: number; setNumber: number }
  | { kind: 'restEx';  queueIndex: number }
  | { kind: 'done' };

type State = {
  sessionStartedAt: number;
  phase: Phase;
  phaseStartedAt: number;        // anchor; advanced forward on resume + visibility-during-work
  phaseDurationMs: number;       // current phase length, mutable by nudge
  pausedAt: number | null;       // ms when paused; null while running (isPaused = pausedAt !== null)
  hiddenAt: number | null;       // ms when hidden during work; null otherwise
  queue: { slug: string }[];     // mutated by Blocked
  completed: string[];           // slugs (array, JSON-serializable)
  removedSlugs: string[];        // captured from Tweak
};

type Action =
  | { type: 'tick' }                                 // NOT persisted
  | { type: 'togglePause' }
  | { type: 'skipForward' }
  | { type: 'skipBack' }                             // clamps within current exercise
  | { type: 'nudge'; deltaMs: number }               // +15s extends phase; -15s shortens (triggers transition if ≤0)
  | { type: 'blocked' }
  | { type: 'visibilityChange'; hidden: boolean }    // first-class, persisted
  | { type: 'endSession' };                          // explicit exit, clears active log

declare function reduce(state: State, action: Action, atMs: number): State;
```

**`msLeft` selector**: `phaseDurationMs - (anchor - phaseStartedAt)` where `anchor = pausedAt ?? hiddenAt ?? atMs`. (If paused or hidden-during-work, the clock is frozen at that timestamp.) The reducer uses this on `tick` to detect transitions.

**Transition rules**:
- `getReady` → `work(queueIndex=0, setNumber=1)`
- `work(i, s)` → `restSet(i, s)` if `s < queue[i].sets`; otherwise mark slug `completed`, then `restEx(i)` if `i+1 < queue.length`, else `done`
- `restSet(i, s)` → `work(i, s+1)`
- `restEx(i)` → `work(i+1, 1)` using `restBetweenExercisesSeconds` of the *upcoming* exercise's block

**`blocked`** (valid in `work` or `restSet`): no-op if current is last in queue. Otherwise: splice current out, insert at `queueIndex + 1`; transition to `restEx(queueIndex)` of length `restBetweenExercisesSeconds.strength` (gives a beat to swap equipment). On return, the blocked exercise starts at set 1. No counter — the persisted action log already records when each block happened.

**`skipBack`**: clamps within the current exercise. From `work(i, s)` with `s > 1` → `restSet(i, s-1)`. From `work(i, 1)` → reset `work(i, 1)` to full duration (does NOT cross into prior exercise — too easy to fat-finger). From `restSet(i, s)` → `work(i, s)` reset to full.

**`nudge`**: adjusts `phaseDurationMs`. If `+15`, extends. If `-15` and would push msLeft ≤ 0, triggers the same transition `skipForward` would.

**Visibility / gap policy** (anchor-advance model):
- During `restSet` / `restEx` / `getReady`: hidden time counts as elapsed (you were actually resting). On `visible` we just resync; no anchor change.
- During `work`: on `hidden`, record `hiddenAt`. On `visible`, advance `phaseStartedAt` by `(atMs - hiddenAt)` and clear `hiddenAt`. So if you backgrounded the app mid-work for 45s, the countdown resumes where it was.
- Pause uses the same shape: on `togglePause→paused`, record `pausedAt`. On `togglePause→running`, advance `phaseStartedAt` by `(atMs - pausedAt)` and clear `pausedAt`.
- Each event is exact (not heuristic) because `visibilityChange` and `togglePause` are persisted actions.

## Persistence — `src/lib/persistence.ts`

```ts
const KEY = 'gym:activeSession';

type PersistedSession = {
  schemaVersion: 1;
  sessionStartedAt: number;
  initialQueue: { slug: string }[];   // captured at Tweak commit
  removedSlugs: string[];
  events: { at: number; action: PersistableAction }[];
  lastEventAt: number;
};

type PersistableAction = Exclude<Action, { type: 'tick' }>;
```

- `appendEvent(action, atMs)` — synchronously pushes onto `events`, updates `lastEventAt`, writes back. Microseconds. Wrap in `try/catch` for `QuotaExceededError`.
- `loadActive()` — returns the persisted blob or `null`.
- `replay(persisted)` — folds events from `initialState(persisted.initialQueue, persisted.removedSlugs, persisted.sessionStartedAt)`, finally applies a synthetic tick at `Date.now()` to derive the *current* phase.
- `clearActive()` — called on `done`, `endSession`, or "Discard" from the resume prompt.
- **Staleness**: if `Date.now() - lastEventAt > 6h`, treat as expired → discard offer only (no resume).
- **Schema mismatch**: if any persisted slug isn't in `data/session.ts`, discard offer only (the exercise list has changed since).

## Tick loop — inside `TimerScreen.svelte`

- `requestAnimationFrame` driven, target ~100ms display refresh (call `reduce(s, {type:'tick'}, performance.now() + performance.timeOrigin)`).
- Stop the rAF loop on `document.hidden === true`; schedule a single `setTimeout` for the next *expected* transition based on `msLeft`; resync on `visibilitychange → visible`.
- `visibilitychange` and `pagehide` both dispatch `{type:'visibilityChange', hidden:true|false}` (iOS standalone fires `pagehide`, not `visibilitychange`, reliably).
- Wake lock re-requested on every `visible` transition (the lock releases on hide).
- Web Audio context **unlocked on the Tweak screen's "Let's go" tap handler** (user gesture). Pre-create + prime an oscillator at zero gain. On every `visible`, call `audioCtx.resume()`.

## Side-effect layer — `src/lib/cues.ts`

Single module, three concerns:

- **Audio**: two short synthesized tones (work-end: rising chirp, rest-end: descending). 3-2-1 click beeps as msLeft crosses 3000/2000/1000. Long "done" chord on `done`. `unlock()` called from Tweak's "Let's go" handler (user gesture); `resume()` called on every `visible`.
- **Haptic**: `navigator.vibrate?.()` wrapped, short pulse on transitions. No-op on iOS.
- **Wake lock**: `navigator.wakeLock.request('screen')`, hold the sentinel, re-request on `visible`, release on `done` / `endSession` / `beforeunload`.

## Screens

**`pages/index.astro` (Home)** — date, "last worked out X days ago" / "first session" line, big **Start session** CTA → `/tweak`, read-only `ExerciseList` (tappable to show pages). One-time iOS install hint banner shown only on iOS Safari outside standalone mode (detected via UA + `navigator.standalone`), dismissable, persisted as `gym:iosHintDismissed`.

**`pages/tweak.astro` (Tweak)** — editable `ExerciseList`: long-press drag-to-reorder within block (strength always before mobility), × per row to remove, **Shuffle** button (shuffles within each block independently), **Reset** link (restores the canonical order + selection from `data/session.ts`), **Let's go** CTA. "Let's go" is disabled while zero exercises remain. The handler: unlock Web Audio, snapshot final queue + removedSlugs into a new `PersistedSession` (empty events), navigate to `/session`.

**`pages/session.astro` (Timer)** — **Entry guard**: a tiny client script checks for an active session in localStorage; if absent, redirects to `/tweak`. Renders `<ResumePrompt>` Astro-side; only after acknowledgment (resume or fresh) does it mount the `<TimerScreen client:only="svelte">` island. This prevents a brief auto-tick before the user has chosen. Layout: huge exercise name, phase label (WORK / REST / GET READY), countdown numerals, set X of Y, controls grid (play/pause centered, skip ±, nudge ±15, **Blocked?**), small **✕ End** in a top corner that dispatches `endSession` after a one-tap confirm (then routes to `/done`), small "peek" affordance on the exercise name (taps open `PeekSheet`). The island updates `document.title` each tick to `M:SS · WORK · {exercise}` (or REST / GET READY) so the phone's status bar / app switcher reflects current state.

**`pages/done.astro` (Done)** — friendly "Done.", total session duration (wall clock minus paused/hidden time), `completed.length` vs `removedSlugs.length`. A small client-side `<script>` reads the active log, writes `gym:lastWorkedOutAt`, then clears the active log. "Back to home" CTA.

**`pages/exercise/[slug].astro` (Show page)** — generated via `getStaticPaths` over all 10 exercises. Name + pattern, sets × reps/duration, photo slot, gif slot, description, tips, things to avoid, back link. **Placeholder strategy**: when `photo` or `gif` is missing, render an inline SVG with the exercise's pattern name centered on a tinted background sized to the final aspect ratio. Layout is final regardless of asset state.

## PWA — `astro.config.mjs`

```js
import { defineConfig } from 'astro/config';
import svelte from '@astrojs/svelte';
import AstroPWA from '@vite-pwa/astro';

// Obscure-path prefix. Defense-in-depth alongside Caddy basic_auth.
// Rotate by changing this token + rebuilding + re-pinning the home-screen icon.
// Generate a fresh token with: openssl rand -hex 6
const BASE = '/g-PATHTOKEN/';

export default defineConfig({
  output: 'static',
  site: 'https://gym.rocketzip.com.au',
  base: BASE,
  integrations: [
    svelte(),
    AstroPWA({
      registerType: 'prompt',           // never auto-swap mid-session
      strategies: 'generateSW',
      base: BASE,
      scope: BASE,
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,webp,woff2,webmanifest}'],
        navigateFallback: `${BASE}index.html`,
      },
      manifest: {
        name: 'Gym',
        short_name: 'Gym',
        start_url: BASE,
        scope: BASE,
        display: 'standalone',
        orientation: 'portrait',
        background_color: '#0b0b0e',
        theme_color: '#0b0b0e',
        icons: [/* 192, 512, 512-maskable */],
      },
      devOptions: { enabled: false },
    }),
  ],
});
```

## Access control & indexing

The brief says "no auth inside the app" — that's about not building accounts, not about exposing the URL. As deployed at `gym.rocketzip.com.au` the app is reachable by anyone, including crawlers. Threat model: keep search engines, casual probes, and randoms out. Real authn/authz would be overkill; three cheap defenses stacked instead.

**1. Caddy `basic_auth` at the edge.** One username, one bcrypt-hashed password, set via env var so the Caddyfile stays free of secrets. Browsers cache the credential after the first prompt; iOS standalone PWAs inherit that cached credential into the home-screen shell, so the day-to-day flow is "tap icon, no prompt." Caveat: the initial install / first service-worker fetch can prompt at awkward moments — install once while online with the password in hand, accept any prompts during precache, then it's silent. If a credential is ever lost from the shell (rare), tap the home-screen icon while online, re-enter the password, and the shell re-caches.

**2. Obscure path prefix.** Site is served at `https://gym.rocketzip.com.au/g-PATHTOKEN/` (where `PATHTOKEN` is a `openssl rand -hex 6` string baked in at build time as the Astro `base`). The bare root `/` returns 404. This is security-through-obscurity — it does not replace basic_auth — but it keeps the URL out of casual share/referer leaks and means the auth prompt is never the first wall a crawler hits. To rotate: change the token, rebuild, redeploy, re-pin the home-screen icon on the phone.

**3. Anti-indexing (belt-and-braces, in case either of the above ever fails).**
- **Public `robots.txt`** served by Caddy *outside* the basic_auth block, returning `User-agent: *\nDisallow: /\n`. Crawlers obeying robots stop here. Served inline via Caddy `respond` so it works regardless of where the build emits assets.
- **`X-Robots-Tag: noindex, nofollow, noarchive, nosnippet`** response header on every protected response (including 401s, so a crawler that probes a URL and gets a 401 still won't index the URL itself).
- **`<meta name="robots" content="noindex, nofollow, noarchive, nosnippet">`** in `Base.astro` head, for the rare crawler that fetches with credentials (none should, but the cost is one line).

**Internal links and the `base` prefix.** Astro does not auto-prefix `href` attributes — `<a href="/tweak">` would point at the root, not the base. Anywhere we navigate (in Astro pages, in Svelte components, in `window.location` assignments in the entry guard / Tweak's "Let's go" handler / DoneScreen's "back to home"), use `import.meta.env.BASE_URL` (e.g. `<a href={`${import.meta.env.BASE_URL}tweak`}>`) so the prefix can be rotated without code edits. Same applies to `getStaticPaths` consumers and any hardcoded redirect target.

**Operational checklist (lives in README, not executed by Claude):**
1. Pick a fresh path token: `openssl rand -hex 6`. Update `BASE` in `astro.config.mjs`.
2. Generate a bcrypt hash: `caddy hash-password` (prompts for password, prints hash).
3. Set the hash on the droplet via Caddy's systemd drop-in: `sudo systemctl edit caddy` and add `Environment="GYM_BASIC_AUTH_HASH=$2a$14$..."` then `sudo systemctl daemon-reload`.
4. `pnpm build && rsync ... && sudo caddy reload --config /etc/caddy/Caddyfile`.
5. On the phone: visit `https://gym.rocketzip.com.au/g-PATHTOKEN/`, accept the basic_auth prompt, add to home screen, confirm the standalone shell opens without re-prompting.

## Visual / styling

- Dark mode default. CSS custom properties for tokens (`--bg`, `--fg`, `--accent-work`, `--accent-rest`, `--accent-warn`).
- Self-hosted **Space Grotesk** (UI) + **JetBrains Mono** (countdown numerals), both in precache.
- Use `100dvh` / `100svh` for full-screen layouts to dodge iOS standalone viewport bugs.
- Buttons sized to 64px+ minimum tap targets. Timer controls reachable one-handed (thumb zone bottom 40% of screen).
- Phase encoded by color: bright accent for WORK, calmer color for REST, warmer color for GET READY.

## Build, deploy, Caddyfile (documented in README, not executed)

**Build**: `pnpm build` (or `npm run build`) → outputs `dist/`.

**Rsync to droplet**:
```bash
pnpm build && rsync -avz --delete --no-perms --omit-dir-times \
  dist/ ben@droplet:/var/www/gym/dist/
```

**Caddyfile block** (sibling to existing Plausible block, same Caddyfile). Replace `g-PATHTOKEN` with the token chosen in `astro.config.mjs`. Requires `GYM_BASIC_AUTH_HASH` in the Caddy process env (see Access control section). The directive is `basic_auth` on Caddy ≥ 2.8 (was `basicauth` in earlier versions — adjust if the droplet is older):
```caddy
gym.rocketzip.com.au {
    # Public robots.txt — served *outside* basic_auth so well-behaved crawlers
    # see Disallow before they ever get a 401 (and 401 URLs can still be indexed)
    @robots path /robots.txt
    handle @robots {
        header Content-Type "text/plain; charset=utf-8"
        respond "User-agent: *\nDisallow: /\n" 200
    }

    # Everything else is behind basic auth
    handle {
        basic_auth {
            ben {env.GYM_BASIC_AUTH_HASH}
        }

        root * /var/www/gym/dist
        encode zstd gzip

        # Belt-and-braces noindex on every response (incl. 401s)
        header X-Robots-Tag "noindex, nofollow, noarchive, nosnippet"

        # Auth'd content: keep shared caches out
        header Cache-Control "private"

        # Service worker + manifest: never cache
        @sw path /g-PATHTOKEN/sw.js /g-PATHTOKEN/registerSW.js /g-PATHTOKEN/manifest.webmanifest
        header @sw Cache-Control "no-cache, no-store, must-revalidate, private"

        # Hashed immutable assets: long cache, but still private (only the auth'd user fetches them)
        @hashed path_regexp \.[a-f0-9]{8,}\.(js|css|woff2?|png|jpg|webp|avif|svg)$
        header @hashed Cache-Control "private, max-age=31536000, immutable"

        # Entry HTML: revalidate every load
        header /g-PATHTOKEN/index.html Cache-Control "no-cache, private"

        file_server
    }
}
```
Apply with `sudo caddy reload --config /etc/caddy/Caddyfile` after pasting alongside the existing block. Verify before reload: `caddy validate --config /etc/caddy/Caddyfile`.

## Execution plan

Phase 1 is delivered in three consecutive parts. Each new session reads `BRIEF.md` + this `PLAN.md`, verifies the previous part's deliverables exist on disk (filling any gaps), then executes only its own part and stops. Architecture sections above are shared context; the sections below define per-part scope and acceptance.

**Commit protocol (manual).** The executing agent must NOT run `git add`, `git commit`, or any other write-side git command — the user commits by hand at every **→ Commit checkpoint** marker below. At each marker the agent: (1) finishes the current step cleanly, leaving the tree in a buildable state; (2) prints a short summary (one or two sentences) of what changed since the last checkpoint plus a suggested commit message; (3) stops and waits for the user to confirm the commit landed before moving on. End-of-part checkpoints follow the same protocol — do not start the next part automatically. If a checkpoint falls between deliverables that share a file (e.g. mid-refactor), wait until the file compiles before stopping.

### Part 1 — Foundation: scaffold + pure logic + tests

**Scope**
- Project init: `package.json` (pnpm preferred, npm works), `tsconfig.json` strict with `@/*` → `src/*` alias, `.gitignore`, `astro.config.mjs` with `@astrojs/svelte` only (PWA integration deferred to Part 3 to keep dev fast). Set `site: 'https://gym.rocketzip.com.au'` and `base: '/g-PATHTOKEN/'` from a top-of-file `const BASE` so Part 3 can reuse it (see *Access control & indexing*). Leave the literal token `g-PATHTOKEN` — the user rotates it at deploy time.
- **→ Commit checkpoint 1.1 — "scaffold":** `pnpm install` runs clean, `pnpm dev` boots (empty routes is fine). Stop and wait for the user to commit.
- `src/data/session.ts` — types per the data model section + 10 exercises with clearly-marked `TODO` stub descriptions/tips/things-to-avoid + `exerciseBySlug` map.
- `src/lib/queue.ts` — pure ops: shuffle within block, reorder within block (no cross-block), remove, blocked-mutation helper.
- `src/lib/machine.ts` — full reducer per the state machine section, plus `msLeft` selector and an `initialState(initialQueue, removedSlugs, sessionStartedAt)` factory.
- `src/lib/persistence.ts` — event log shape, `createActive` (used by Tweak in Part 2), `appendEvent`, `loadActive`, `replay`, `clearActive`, staleness (>6h) + schema-mismatch (unknown slug) handling.
- `src/lib/storage.ts` — `gym:lastWorkedOutAt` read/write helpers.
- Vitest config + tests for the full reducer matrix: GetReady→work; work→restSet→work; last-set-of-last-exercise → done; Blocked moves to N+1 and restarts at set 1; Blocked no-op on last; skipBack clamps within exercise; nudge ±15 (including negative-triggers-transition); pause anchor advance; visibility-during-work suspends anchor; visibility-during-rest elapses naturally; `endSession` → `done`; full event-log replay equivalence.
- README stub with `pnpm dev` / `pnpm test` lines; full deploy section is deferred to Part 3.
- **→ Commit checkpoint 1.2 — "Part 1 complete":** `pnpm exec astro check` clean, `pnpm test` green. Stop and wait for the user to commit before Part 2 begins (in a new session).

**Verification (Part 1)**
- `pnpm install` clean.
- `pnpm exec astro check` clean.
- `pnpm test` green; every reducer rule above has at least one test.
- `pnpm dev` boots without errors (routes will be empty — that's expected).

### Part 2 — Static UI: home, tweak, exercise show, done, stub session

Assumes Part 1 is on disk. Reads `data/session.ts`, `lib/persistence.ts`, `lib/storage.ts` from Part 1.

**Scope**
- `src/layouts/Base.astro` + `src/styles/global.css`: dark tokens (`--bg`, `--fg`, `--accent-work`, `--accent-rest`, `--accent-warn`), large type, 64px+ tap targets, `100dvh`/`100svh` layouts, phase colors. Fonts can be system-stack here; self-hosted fonts land in Part 3. `Base.astro` `<head>` must include `<meta name="robots" content="noindex, nofollow, noarchive, nosnippet">` (anti-indexing layer 3 — see *Access control & indexing*).
- **Base-prefix discipline**: every internal navigation in this part — `<a href>` in Astro pages, links in `ExerciseList.svelte`, the Tweak "Let's go" handler's `window.location` assignment, the Done screen's "back to home", the entry-guard redirect to `/tweak` — must prefix with `import.meta.env.BASE_URL` (e.g. `` `${import.meta.env.BASE_URL}tweak` ``). Astro does not auto-prefix `href`. Centralize this if it helps (small `link.ts` helper) but every navigation site uses the helper, no hardcoded `/tweak` strings.
- `src/components/ExerciseList.svelte` — props for read-only vs editable; long-press drag-to-reorder within block (strength block above mobility block, no cross-block dragging); × remove; shuffle within block independently.
- **→ Commit checkpoint 2.1 — "layout + list component":** `Base.astro`, `global.css`, and `ExerciseList.svelte` exist; `pnpm dev` renders without errors (pages still placeholder is fine). Stop and wait for the user to commit.
- `src/pages/index.astro` — date, "last worked out X days ago" / "first session — let's go" line from `gym:lastWorkedOutAt`, big **Start session** CTA → `/tweak`, read-only `ExerciseList` with each row tappable to the show page, iOS install hint banner (UA + `navigator.standalone` detect, dismissable, persisted as `gym:iosHintDismissed`).
- `src/pages/tweak.astro` — editable `ExerciseList`, **Shuffle** (within each block independently; two taps reshuffles), **Reset** (canonical order + selection from `data/session.ts`), **Let's go** (disabled with zero exercises; handler: prep the Web Audio unlock hook for Part 3 to wire into, call `persistence.createActive(finalQueue, removedSlugs)`, navigate to `/session`).
- **→ Commit checkpoint 2.2 — "home + tweak":** Index and Tweak both render and wire to each other; "Let's go" writes `gym:activeSession` and navigates. Stop and wait for the user to commit.
- `src/pages/exercise/[slug].astro` — `getStaticPaths` over all 10 exercises; name + pattern, sets × reps/duration, photo slot, gif slot, description, tips, things-to-avoid, back link. Inline-SVG placeholder when `photo`/`gif` is missing: pattern name centered on tinted background at final aspect ratio, so layout doesn't shift when real assets land.
- `src/pages/done.astro` + `src/components/DoneScreen.svelte` — reads active log if present, computes wall-clock-minus-paused duration, writes `gym:lastWorkedOutAt`, clears active log, shows duration + completed-vs-removed count, big "back to home".
- `src/pages/session.astro` — **stub only**: tiny client script checks active log, redirects to `/tweak` if absent, otherwise renders a "Timer coming in Part 3" placeholder. Keeps Tweak → Session navigation testable end-to-end.
- **→ Commit checkpoint 2.3 — "Part 2 complete":** all show pages, done, and session stub render; full Part 2 verification list passes. Stop and wait for the user to commit before Part 3 begins (in a new session).

**Verification (Part 2)**
- `pnpm dev` renders index, tweak, all 10 exercise show pages, done, session stub at the `/g-PATHTOKEN/` base path. No console errors.
- View-source on any rendered page shows `<meta name="robots" content="noindex, nofollow, noarchive, nosnippet">` in the head.
- Grep `src/` for hardcoded `href="/` — should find none except inside `import.meta.env.BASE_URL` templates.
- Tweak: long-press reorder works within block only, × removes, Shuffle reshuffles within blocks, Reset restores canonical state, "Let's go" writes `gym:activeSession` to localStorage and navigates to `/session`. With zero exercises, "Let's go" is disabled.
- Index "last worked out X days ago" reads `gym:lastWorkedOutAt`; "first session" line shows when absent.
- Visit `/done` directly with a synthetic active log written to localStorage → `gym:lastWorkedOutAt` is updated and active log is cleared.
- iOS install hint banner appears only in iOS Safari outside standalone mode; dismissal persists across reloads.
- `pnpm exec astro check` clean. Part 1 tests still green.

### Part 3 — Timer island, PWA, polish, deploy docs

Assumes Parts 1 + 2 are on disk. Replaces the stub session page with the real timer.

**Scope**
- **Carry-over from Part 2**: `src/components/TweakScreen.svelte` has stray scratchpad text after the closing `</style>` tag. Svelte treats anything outside `<script>` / `<style>` at the top level as template markup, so this will render as visible text at the bottom of the Tweak screen. Remove it as the first thing in this part and verify by loading `/tweak` in `pnpm dev`.
- `src/lib/cues.ts` — Web Audio synthesized tones (rising chirp on work-end, descending on rest-end, 3-2-1 click beeps as `msLeft` crosses 3000/2000/1000, "done" chord on completion); `unlock()` called from Tweak's existing "Let's go" handler (wire into the Part 2 hook); `resume()` on every `visible`; Vibration API wrapper (no-op on iOS); Wake Lock acquire / re-acquire-on-visible / release-on-done-or-endSession-or-beforeunload.
- **→ Commit checkpoint 3.1 — "side-effect layer":** `cues.ts` exists; the Tweak "Let's go" handler now invokes `unlock()`. App still builds with the Part 2 session stub in place. Stop and wait for the user to commit.
- `src/components/TimerScreen.svelte` — the island. rAF loop at ~100ms display refresh dispatching `{type:'tick'}` to the reducer; on `document.hidden === true` stop rAF and arm a single `setTimeout` for the next expected transition; dispatch `{type:'visibilityChange', hidden}` on both `visibilitychange` and `pagehide` (iOS standalone fires `pagehide`); re-request wake lock + `audioCtx.resume()` on `visible`; update `document.title` to `M:SS · WORK · {exercise}` (or REST / GET READY) each tick; render huge exercise name, phase label, countdown numerals, set X of Y, controls grid (play/pause centered + biggest, skip ±, ±15s nudge, **Blocked?**, ✕ End in a top corner with one-tap confirm → `endSession` + route to `/done`).
- `src/components/PeekSheet.svelte` — bottom-sheet modal over the timer; timer keeps running behind; one-tap dismiss.
- `src/components/ResumePrompt.svelte` — Astro-side gate on `session.astro` that offers Resume / Discard; Discard calls `clearActive`. Only after acknowledgment does `<TimerScreen client:only="svelte">` mount.
- `src/pages/session.astro` — replace the Part 2 stub: entry-guard client script (redirect to `/tweak` if no active log) → `<ResumePrompt>` → conditional island mount.
- **→ Commit checkpoint 3.2 — "timer island":** end-to-end session runs in `pnpm dev` (GetReady → strength → mobility → done); pause/skip/nudge/Blocked all work; crash-recovery via ResumePrompt works. Stop and wait for the user to commit.
- `@vite-pwa/astro` integration in `astro.config.mjs` per the PWA section above; `registerType: 'prompt'` so service-worker updates never auto-swap mid-session.
- `public/icons/` — placeholder PWA icons (192, 512, 512-maskable). Simple SVG-derived PNGs are fine; user can replace later.
- Self-hosted **Space Grotesk** + **JetBrains Mono** variable fonts in `public/fonts/` with `@font-face` declarations in `global.css`; both precached via the existing `globPatterns`.
- **→ Commit checkpoint 3.3 — "PWA + assets":** `pnpm build` produces `dist/` with `sw.js` + `manifest.webmanifest`; built app loads offline; fonts render. Stop and wait for the user to commit.
- README finalize: `pnpm dev` / `pnpm build` / `pnpm test`, rsync command targeting the droplet, **full Caddyfile block including `basic_auth`, public `/robots.txt`, and `X-Robots-Tag` header** (per *Access control & indexing*), the operational checklist for choosing a path token and generating + installing the bcrypt hash, `caddy validate` step, "apply with `sudo caddy reload --config /etc/caddy/Caddyfile`" note, and common troubleshooting (esp. iOS install: install while online with the password ready, accept any precache prompts).
- **→ Commit checkpoint 3.4 — "Part 3 complete / Phase 1 ship":** full Part 3 verification list passes; README has the complete deploy + Caddyfile + bcrypt-hash checklist. Stop and wait for the user to commit. Do not deploy.

**Verification (Part 3)**
- End-to-end run from `/`: Start → Tweak → Let's go → 5s GetReady with 3-2-1 cues → strength block → mobility block → done. Audio plays, haptic fires on Android, wake lock holds.
- Pause picks up where it left off; background-during-work suspends the countdown; background-during-rest elapses naturally.
- **Blocked?** moves current exercise to N+1, transitions to inter-exercise rest, restarts blocked exercise at set 1 on return; Blocked on last exercise is a no-op.
- Skip back clamps within current exercise; nudge ±15 works; nudging into ≤0 ms triggers a transition equivalent to skip forward.
- ✕ End mid-session routes to `/done` and clears the active log.
- **Crash recovery**: start session, advance a few phases, force-quit the tab/app, reopen `/session` → ResumePrompt offers the correct exercise + phase + remaining time. Discard wipes the log; direct visit to `/session` with no log redirects to `/tweak`.
- **PWA**: manifest detected at `/g-PATHTOKEN/manifest.webmanifest`, `start_url` and `scope` both `/g-PATHTOKEN/`, install prompt available (or iOS Add-to-Home-Screen with the hint banner). Installed app loads with airplane mode on and runs a full session offline.
- **Access control (manual against the deployed site, before the user installs)**:
  - `curl -sI https://gym.rocketzip.com.au/g-PATHTOKEN/` returns `401 Unauthorized` without credentials, and includes `X-Robots-Tag: noindex, ...`.
  - `curl -sI -u ben:WRONG https://gym.rocketzip.com.au/g-PATHTOKEN/` still 401s.
  - `curl -sI -u ben:RIGHT https://gym.rocketzip.com.au/g-PATHTOKEN/` returns `200` with `Cache-Control: no-cache, private` and `X-Robots-Tag: noindex, ...`.
  - `curl -s https://gym.rocketzip.com.au/robots.txt` returns `User-agent: *\nDisallow: /\n` *without* auth (200, public).
  - `curl -sI https://gym.rocketzip.com.au/` returns 404 (bare root not exposed).
  - Rendered HTML contains `<meta name="robots" content="noindex, nofollow, noarchive, nosnippet">`.
  - On iOS: install the home-screen icon while online, force-quit, reopen — opens to the app without re-prompting for the password.
- **Title bar** updates as countdown runs (visible in browser tab + iOS app switcher).
- **iOS specifics**: Wake Lock holds through a real 5-minute idle; Web Audio works after the first "Let's go" tap and survives background-then-foreground.
- `pnpm build` produces `dist/` including `sw.js` + `manifest.webmanifest`. `pnpm exec astro check` clean. Part 1 tests still green.
- Caddyfile snippet present in README and reviewed by the user before they apply it; `caddy validate` clean locally if available. **Do not deploy** — user applies manually.

## Critical files to be modified

- `/Users/Ben/code/benschem/gym/src/lib/machine.ts` — reducer + selectors
- `/Users/Ben/code/benschem/gym/src/lib/persistence.ts` — event log + replay
- `/Users/Ben/code/benschem/gym/src/lib/queue.ts` — pure queue ops
- `/Users/Ben/code/benschem/gym/src/components/TimerScreen.svelte` — island, tick loop, side effects
- `/Users/Ben/code/benschem/gym/src/components/ResumePrompt.svelte` — gates the island
- `/Users/Ben/code/benschem/gym/src/data/session.ts` — fixed workout data
- `/Users/Ben/code/benschem/gym/astro.config.mjs` — Astro + Svelte + PWA wiring
- `/Users/Ben/code/benschem/gym/README.md` — dev / build / deploy / Caddyfile snippet

## Out of scope (do not build)

Backend, SQLite, per-set rep/weight tracking, sync, warmup flow, at-home L-sit, A/B split, progression hints. Phase 2 will reuse the event log as the wire format to a tiny SQLite-backed sync endpoint — no plumbing for that in Phase 1.
