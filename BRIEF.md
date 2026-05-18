# Gym Session App — Phase 1 Brief

## What this document is

A self-contained brief for building Phase 1 of a personal gym session app. Treat the **workout plan in this document as fixed input data** — your job is to build the app, not redesign the training plan. Edits to the plan happen in code later.

You should **plan the implementation before writing code**. Confirm the data model and timer state machine, ask about ambiguities, then build.

---

## User context

- Single user (the owner). No auth, no multi-user concerns ever.
- ADHD. Friction kills consistency. Every UX decision should optimize for "open app, follow it, leave."
- Ex-gymnast in late 30s, returning to training after a long gap.
- Will use the app on a phone in a 24-hour gym (Snap Fitness). Phone goes face-down on a bench between sets.
- Already runs a server (see `../plausible-server/README.md`) hosting Plausible Analytics behind Caddy with auto-HTTPS on Ubuntu/Docker. New app deploys alongside it.

---

## What we're building

A **mobile-first PWA** that runs an opinionated, hardcoded gym session end-to-end with an auto-advancing timer. Open the app, tap "Start session," put the phone down, follow the audio/haptic cues, leave the gym in ~35–40 minutes.

### Core philosophy: this is a movement template, not a program

Five strength patterns (squat, hinge, horizontal push, vertical push, pull) and five mobility capacities (deep squat position, end-range overhead, hip hinge length, spinal segmentation, single-leg stability) cover ~80–90% of general strength and health needs for an adult. The current exercise choices are _one valid implementation_ of those patterns. The user will swap exercises directly in the data file over time as needs change. Each exercise's show page should note **which pattern/capacity it fills** so a future swap stays principled.

---

## Phase 1 scope (build this)

- Index page: big "Start session" button + tappable list of today's exercises in order (read-only — editing lives on the Start session screen).
- Start session screen between index and timer: reorder exercises (long-press drag, within block — strength always before mobility), remove ones you're not doing today, shuffle each block. Big "Let's go" button to commit and start.
- Show page per exercise: photo slot, GIF slot, description, tips, things to avoid, "fills [pattern]" note. **Stub content** for everything except names — structure must be there so the user can fill text and images in later without code changes.
- 5-second "Get ready" lead-in (with 3-2-1 cues) before the first work phase, so the phone can be set down.
- Auto-advancing session timer covering the full session (strength block → mobility block → done screen).
- **Blocked?** mid-session button: if equipment is in use, the current exercise is moved to right after the next one in the queue and the timer continues with the next exercise. On return, the blocked exercise restarts from set 1. No mid-session "skip exercise" — removal happens upfront on the Start session screen.
- Peek-at-exercise during the session opens as a bottom sheet/modal over the timer — timer keeps running, one tap to dismiss.
- End-of-session "done" screen with session duration + "last worked out X days ago" tracked in localStorage.
- PWA: installable to home screen, service worker for full offline use (gym wifi is unreliable).
- Wake lock (screen stays on during session).
- Audio + haptic cues at every transition (set ends, rest ends, exercise changes).

## Phase 2 scope (do NOT build now — but data model should not preclude it)

- Tiny backend container with SQLite for per-set rep/weight tracking and history
- Sync from frontend (with offline queue) when network is available
- Progression view across sessions

---

## Tech stack

- **Astro** — static-first, islands architecture for the interactive timer component, easy to add server routes in Phase 2 without migrating frameworks. Use Svelte for the timer island.
- **PWA** — manifest + service worker. App Shell pattern. Cache the entire app on install; data is bundled, not fetched.
- **TypeScript** throughout.
- **No backend in Phase 1.** Static files only.
- **Hosting**: Caddy serves the built `dist/` directory at `gym.rocketzip.com.au`. Add a single Caddyfile entry alongside the existing Plausible setup. Deploy is `astro build` + rsync (or similar simple flow).

---

## Visual style

- **Bold, high-contrast, gym-friendly.** Dark mode default. Sweaty hands, bright lights, glance-and-go.
- Very large type, very large tap targets (timer controls should be reachable one-handed).
- Minimal chrome. The timer screen should be readable from arm's length on a bench.
- Use color to encode state (e.g. work = bright accent, rest = calmer color).
- Don't make it look generically AI-designed. Opinionated typography and layout.

---

## Workout plan (treat as fixed data input)

### Session structure

| Block    | Exercises | Sets | Work          | Rest between sets | Rest between exercises |
| -------- | --------- | ---- | ------------- | ----------------- | ---------------------- |
| Strength | 5         | 3    | 8 reps (~30s) | 90s               | 90s                    |
| Mobility | 5         | 2    | 30s hold      | 15s               | 15s                    |

**Total estimated session: ~35–40 minutes** (excluding the user's own warmup, which is intentionally not in the app).

For the timer: each "rep set" has an estimated duration the timer counts down (default ~30s for 8 reps), but the user can tap "next" to skip ahead if they finish early, or 15s back/forward to nudge.

### Strength block (in order)

1. **Goblet squat** — fills _squat_ pattern
2. **Romanian deadlift** (dumbbells) — fills _hinge_ pattern
3. **Dumbbell bench press** — fills _horizontal push_ pattern
4. **Lat pulldown** (or assisted pull-up if available) — fills _pull_ pattern
5. **Dumbbell shoulder press** — fills _vertical push_ pattern

### Mobility block (in order)

1. **Deep squat hold** — fills _deep squat position_ capacity
2. **Cossack squat** — fills _single-leg stability_ capacity. Note: this one is technically reps not a hold, but treat it as a 30s timed block where the user alternates sides slowly.
3. **Pancake stretch** — fills _hip hinge length_ capacity
4. **Dead hang** — fills _end-range overhead_ capacity
5. **Wall handstand** — fills _spinal segmentation_ capacity (and overhead)

### Suggested data model

```ts
type Exercise = {
  slug: string;
  name: string;
  block: 'strength' | 'mobility';
  pattern: string; // e.g. 'squat', 'deep squat position'
  sets: number;
  workSeconds: number; // estimated duration for one set
  restSeconds: number; // between sets in this exercise
  reps?: number; // strength only, for display
  description: string; // stub OK
  tips: string[]; // stub OK
  thingsToAvoid: string[]; // stub OK
  photo?: string; // path, stub OK
  gif?: string; // path, stub OK
};

type Session = {
  strength: Exercise[];
  mobility: Exercise[];
  restBetweenExercisesSeconds: { strength: number; mobility: number };
};
```

---

## Timer behavior

### State machine

States flow: `idle → getReady (5s) → strength_set → strength_rest → ... → mobility_hold → mobility_rest → ... → done`

Mid-session, **Blocked?** mutates the queue (moves the current exercise to position N+1) and transitions to an inter-exercise rest before the next exercise begins. Blocked counts re-insertion only — the exercise's own set counter resets to 1 on return.

### Controls (all should be huge tap targets)

- **Play / pause** — central, biggest button
- **Skip forward** — jumps to the next phase (next set, next rest, or next exercise)
- **Skip back** — jumps to the previous phase
- **−15s / +15s** — nudge the current countdown (video-player style)
- **Blocked?** — for when the machine/rack/weights are in use. Moves the current exercise to right after the next one in the queue and switches to that next exercise (with the standard inter-exercise rest leading in). On return, the blocked exercise restarts from set 1. If the current exercise is the last in the queue, the button is a no-op. _(Removing an exercise entirely is done upfront on the Start session screen — there is no "Skip exercise" mid-session.)_

### Cues

- **Audio**: short beep at 3-2-1 countdown before transitions; distinct sound for set-end vs rest-end. Web Audio API.
- **Haptic**: vibration pulse at transitions. Vibration API.
- **Wake lock**: request on session start, release on done/exit.

### Display

The active screen should show, very large:

- Current exercise name
- Current phase (WORK / REST)
- Reps target if work phase, "rest" if rest
- Countdown timer
- Set X of Y indicator
- Quick affordance to peek at the exercise's show page — opens as a bottom sheet/modal over the timer, timer keeps running behind it, one tap to dismiss

---

## Index page

- Today's date and a friendly "last worked out X days ago" or "first session — let's go" line, sourced from localStorage.
- Big primary CTA: **Start session** — opens the start screen (not the timer directly).
- Below: ordered list of today's exercises (5 strength, 5 mobility) — each tappable to open its show page. Show pattern label next to each name. Read-only on this screen.

---

## Start session

A staging screen between Index and the timer. Same list as the home page, now editable:

- **Reorder** within a block via long-press drag. Strength always comes before mobility — no cross-block dragging.
- **Remove** an exercise from today's session via an × on each row. Removed exercises won't appear in the timer and are counted as "removed" on the done screen. (Removal is per-session, not persistent — the next session starts from the full list again.)
- **Shuffle** randomizes the order within the strength block and within the mobility block independently. Two taps in a row reshuffles.
- Big **Let's go** button at the bottom commits the order and starts the 5-second get-ready countdown.
- Back returns to the index without starting.

---

## Show page

For each exercise:

- Name + which pattern it fills
- Sets × reps (or sets × duration for mobility)
- Photo slot (placeholder image OK)
- GIF slot (placeholder OK)
- Description (stub text OK — leave clearly marked TODO comments so the user knows what to fill in)
- Tips list (stub OK)
- Things to avoid list (stub OK)
- Back to index

---

## End-of-session screen

- Friendly "Done." message
- Total session duration
- Number of exercises completed (vs removed on Start session)
- Update localStorage with last-worked-out timestamp
- Big "back to home" button

---

## Repo + deploy

- Repo lives at `~/code/benschem/gym` (current directory).
- Initialize git, sensible `.gitignore`, README with one-command dev + build + deploy instructions.
- Domain: `gym.rocketzip.com.au` — serve the built `dist/` via Caddy on the existing droplet alongside Plausible. Don't actually deploy as part of this build; just document the steps and add the Caddyfile snippet to the README so the user can apply it.

---

## Out of scope for Phase 1 (do not build)

- Backend, database, sync, accounts
- Tracking reps/weights per set
- Warmup flow (user does this themselves on the treadmill)
- At-home L-sit practice (separate context, not gym session)
- Multiple workout days / A-B split
- Shuffle-the-order button
- Progression hints / coaching text

If any of these feel essential to make Phase 1 coherent, surface the question before building rather than scope-creeping.

---

## Working agreement

1. Read this brief end to end. **Plan first.** Propose the file structure, the data model, the timer state machine. Confirm with me before writing code.
2. Ask about anything ambiguous. Don't assume.
3. Don't redesign the workout plan — it's input data. If you have strong opinions about the training, save them for after Phase 1 ships.
4. Once aligned on the plan, build Phase 1 and stop. Don't pre-build Phase 2 hooks beyond what the data model naturally allows.
5. When done: short README, working dev server, working `astro build`, manual instructions for the user to deploy to their existing Caddy server.
