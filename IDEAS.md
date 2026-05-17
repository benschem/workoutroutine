# Design / UX implementation plan

Each session below is atomic — pick one up, ship it, stop. Sessions are ordered so foundations come before items that depend on them; within that, higher-priority items come first. Item order inside a session is suggested working order.

## Decisions locked in

- Forced Tweak step stays — no quick-start, no shortcuts
- Coverage indicators only — no streaks or scoring surfaces
- Explicit peek only — sheet never auto-opens
- Button-only pause — no tap-anywhere zoning
- Audio-only mode deferred to Phase 2
- Phase-coded palette stays (orange / blue / yellow)
- Countdown numerals to use Big Shoulders Display (free, self-hosted)
- "Fills [pattern]" header keeps the bordered mono chip; the "Fills" uppercase prefix gets dropped

---

## Session 2 — Hierarchy & navigation conventions

Typographic and navigation rules that apply across all screens.

- Define a real label scale — split the single `.label` into 2–3 tiers (section header / micro label / meta line) so they don't all read identically
- Section header labels collapse fix on show page — About / Tips / Avoid become a proper section-header tier rather than `<h2 class="label">`
- Block-label trailing hairline (the `::after` line on STRENGTH/MOBILITY) — decide: extend to all section dividers so the line means "section", or drop entirely
- Index date line treatment — pick a style that doesn't echo block-label uppercase (e.g. day number bolder, regular case)
- Back-affordance convention — settle one rule across screens (linkish "← Back" on show & tweak, pill "✕ End" on timer, nothing on resume/done is inconsistent today)

## Session 3 — Index & Tweak chrome

The shared `ExerciseList` drives both — tighten once, both screens get it.

- Drop "TODAY" label on the index or replace with a real divider — currently sits redundant directly above "STRENGTH"
- Borderless exercise rows — replace surface+border+radius per row with hairline dividers; press state adds weight
- Pattern badge becomes inline dim mono text instead of a bordered chip — stops competing with row name and chevron
- Chevron `›` beefed up or replaced — currently the only "tappable" cue, and barely visible
- Word echo on home — date label "TODAY · MAY 17" and post-session headline "TODAY." use the same word; pick a different one for one
- Bigger drag handle on Tweak rows / left-edge swipe-to-remove

## Session 4 — Tweak feature additions

Builds out the Tweak screen with the new pattern-coverage system; Session 5 then reuses the same utility on Home and Done.

- Add a coverage computation utility (`lib/coverage.ts`) — returns covered / uncovered patterns for a given queue
- Pattern coverage matrix at top of Tweak — 2×5 grid, dim/strike when uncovered
- Live duration recalc as exercises are removed — surface the new total alongside the matrix
- Block-level shuffle button in the header strip — replaces the single Shuffle button below
- Tweak instruction hint redesigned — drop the small uppercase letter-spaced line; use body case or icon + short phrase

## Session 5 — Coverage propagation

Reuse the Session 4 utility on the two other surfaces that need coverage signal.

- Coverage glyph row on Home — tiny dots for each pattern, dimmed if removed today
- Coverage recap as hero element on Done — "Squat ✓ Hinge ✓ Push ✓ Pull ✓ Vertical ✓" pushed above the timing stats

## Session 6 — Home additions

Pre-session context and resume affordance on the home screen.

- Estimated session duration shown up front ("~37 min · 10 exercises")
- Active-session resume banner — surface in-progress session on home (the resume prompt currently only shows once you reach /session)
- Mini chart of last N sessions duration

## Session 7 — Countdown identity & phase chrome

The timer numerals are the visual signature of the app. Make them carry it.

- Swap countdown numerals to Big Shoulders Display — self-host the variable woff2 alongside the existing fonts
- Pulse/scale numerals during the final 3-2-1 ticks
- Timer phase chip ("REST") drops the pill border — coloured uppercase text in `--phase` carries state on its own

## Session 8 — Timer content & set hierarchy

Replace text with glanceable visual encoding on the timer body.

- Set dots ●●○ replace "Set 2 of 3" text
- Timer meta line restructure — separate set state from rep prescription (two stacked lines, or fold reps into the new set-dots row)
- "Up next" mini-chip during rest phases — show the next exercise name
- Make the peek affordance more obvious — whole exercise-name button feels pressable, not just the tiny info dot

## Session 9 — Timer visualisation

Spatial encoding of time and overall progress.

- Progress ring around the countdown — readable across the gym in peripheral vision
- Phase transition full-screen flash — 200ms wash of `--phase` at work↔rest boundaries
- Session progress bar — hairline at top edge showing exercise N of total
- Respect `prefers-reduced-motion` — fade alternatives for the new flash and pulse animations

## Session 10 — Exercise show page

Content-heavy upgrade for the per-exercise detail screen.

- "Fills [pattern]" header drops the "Fills" prefix — keep the bordered mono chip only
- "Why this pattern" mini-essay per exercise — one paragraph explaining why this pattern is in the template
- Body-region SVG diagram showing worked regions
- "Swap candidates" list — other exercises that fill the same pattern (plain text for now)

## Session 11 — Peek, Done polish & AMOLED

Smallholder finishes that don't belong with a larger session.

- Peek sheet "Got it" CTA quieter — peek is informational, not a decision; swipe-down dismissal or small close button
- GIF in peek autoplays only when peek is open
- Done "Back to home" CTA quieter — stats are the hero of the done screen; demote the exit button
- AMOLED true-black background variant
