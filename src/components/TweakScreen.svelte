<script lang="ts">
  import ExerciseList from './ExerciseList.svelte';
  import {
    buildInitialQueue,
    insertAtEndOfBlock,
    remove as removeFromQueue,
    reorderWithinBlock,
    shuffleBlock,
    type QueueEntry,
  } from '@/lib/queue';
  import {
    exerciseBySlug,
    mobilitySlots,
    session,
    strengthSlots,
    type Block,
    type Location,
    type Pattern,
  } from '@/data/session';
  import { computeCoverage, type PatternCoverage } from '@/lib/coverage';
  import { createActive } from '@/lib/persistence';
  import { unlockAudio } from '@/lib/cues';
  import { getLastLocation, setLastLocation } from '@/lib/storage';
  import { link } from '@/lib/link';

  let location = $state<Location>(getLastLocation());
  let queue = $state<QueueEntry[]>(buildInitialQueue(location));
  let removedSlugs = $state<string[]>([]);
  let starting = $state(false);

  let coverage = $derived(computeCoverage(queue, location));
  let durationMin = $derived(estimateDurationMinutes(queue));

  // Display labels for the coverage matrix — trimmed from canonical pattern
  // names so each cell stays a single readable line on narrow screens.
  const PATTERN_LABEL: Record<Pattern, string> = {
    squat: 'squat',
    hinge: 'hinge',
    'horizontal push': 'horizontal push',
    pull: 'pull',
    'vertical push': 'vertical push',
    'deep squat position': 'deep squat',
    'single-leg stability': 'single-leg',
    'hip hinge length': 'hip hinge',
    'end-range overhead': 'overhead',
    'spinal segmentation': 'spine',
  };

  function estimateDurationMinutes(q: QueueEntry[]): number {
    if (q.length === 0) return 0;
    let totalSec = session.getReadySeconds;
    for (let index = 0; index < q.length; index++) {
      const ex = exerciseBySlug[q[index]!.slug]!;
      totalSec += ex.sets * ex.workSeconds;
      totalSec += (ex.sets - 1) * ex.restSeconds;
      if (index < q.length - 1) {
        const nextEx = exerciseBySlug[q[index + 1]!.slug]!;
        // Inter-exercise rest is keyed to the upcoming exercise's block,
        // mirroring the timer state machine.
        totalSec += session.restBetweenExercisesSeconds[nextEx.block];
      }
    }
    return Math.round(totalSec / 60);
  }

  function handleReorder(fromIndex: number, toIndex: number) {
    queue = reorderWithinBlock(queue, fromIndex, toIndex);
  }

  function handleRemove(slug: string) {
    queue = removeFromQueue(queue, slug);
    if (!removedSlugs.includes(slug)) {
      removedSlugs = [...removedSlugs, slug];
    }
  }

  function handleShuffleBlock(block: Block) {
    queue = shuffleBlock(queue, block);
  }

  function handleRestore(row: PatternCoverage) {
    const slots = row.block === 'strength' ? strengthSlots : mobilitySlots;
    const slot = slots.find((s) => s.pattern === row.pattern);
    if (!slot) return;
    const slug = slot.variants[location].slug;
    queue = insertAtEndOfBlock(queue, slug, row.block);
    removedSlugs = removedSlugs.filter((s) => s !== slug);
  }

  function handleReset() {
    queue = buildInitialQueue(location);
    removedSlugs = [];
  }

  function handleLocation(next: Location) {
    if (next === location) return;
    location = next;
    setLastLocation(next);
    // Flipping is a context switch: reset to canonical order for the new
    // location and drop any prior edits, same effect as Reset.
    queue = buildInitialQueue(next);
    removedSlugs = [];
  }

  function handleLetsGo() {
    if (queue.length === 0 || starting) return;
    starting = true;

    // Unlock Web Audio inside this user gesture — iOS will keep it usable
    // for the session if it survives in the same browsing context.
    unlockAudio();

    const finalQueue = queue.map((entry) => ({ slug: entry.slug }));
    createActive(finalQueue, removedSlugs);
    window.location.href = link('session');
  }
</script>

<div class="tweak">
  <div
    class="location-toggle"
    role="radiogroup"
    aria-label="Where are you training?"
  >
    <button
      class="location-option"
      class:active={location === 'gym'}
      role="radio"
      aria-checked={location === 'gym'}
      type="button"
      onclick={() => handleLocation('gym')}
    >
      Gym
    </button>
    <button
      class="location-option"
      class:active={location === 'home'}
      role="radio"
      aria-checked={location === 'home'}
      type="button"
      onclick={() => handleLocation('home')}
    >
      Home
    </button>
  </div>

  <ExerciseList
    queue={queue}
    mode="editable"
    onReorder={handleReorder}
    onRemove={handleRemove}
    onShuffleBlock={handleShuffleBlock}
  />

  <div class="tweak-controls">
    <button class="btn btn--ghost" type="button" onclick={handleReset}>
      Reset
    </button>
  </div>

  <section class="summary" aria-label="Session summary">
    <header class="summary-header">
      <span class="label summary-label">Session</span>
      <span class="summary-duration">
        {durationMin === 0 ? '—' : `~${durationMin} min`}
      </span>
    </header>
    <ul class="matrix" aria-label="Pattern coverage">
      {#each coverage as row (row.pattern)}
        <li class="matrix-cell" class:uncovered={!row.covered}>
          {#if row.covered}
            {PATTERN_LABEL[row.pattern]}
          {:else}
            <button
              type="button"
              class="matrix-restore"
              aria-label={`Add ${PATTERN_LABEL[row.pattern]} back`}
              onclick={() => handleRestore(row)}
            >
              {PATTERN_LABEL[row.pattern]}
            </button>
          {/if}
        </li>
      {/each}
    </ul>
  </section>

  <button
    class="btn btn--primary btn--xl tweak-go"
    type="button"
    onclick={handleLetsGo}
    disabled={queue.length === 0 || starting}
  >
    {queue.length === 0 ? 'Add something first' : "Let’s go"}
  </button>
</div>

<style>
  .tweak {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
  }
  .location-toggle {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 4px;
    padding: 4px;
    border: 1px solid var(--border);
    border-radius: var(--radius-pill);
    background: var(--surface);
  }
  .location-option {
    appearance: none;
    background: transparent;
    border: none;
    color: var(--muted);
    font-family: inherit;
    font-size: 0.95rem;
    font-weight: 700;
    letter-spacing: 0.04em;
    padding: 14px var(--space-2);
    min-height: 48px;
    border-radius: var(--radius-pill);
    cursor: pointer;
    transition: background 140ms ease, color 140ms ease;
  }
  .location-option.active {
    background: var(--accent);
    color: var(--bg);
  }
  .location-option:active:not(.active) {
    color: var(--fg);
  }

  /* Session summary: top-of-screen orientation — what's covered today and
     roughly how long it'll take. Updates live as the queue changes. */
  .summary {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    padding: var(--space-2) var(--space-3) var(--space-3);
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    background: var(--surface);
  }
  .summary-header {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: var(--space-2);
  }
  .summary-label {
    color: var(--muted);
  }
  .summary-duration {
    font-family: var(--font-mono);
    font-size: 1.0625rem;
    font-weight: 600;
    color: var(--fg);
    letter-spacing: -0.01em;
  }
  .matrix {
    display: flex;
    flex-direction: column;
    gap: 4px;
    margin: 0;
    padding: 0;
  }
  .matrix-cell {
    font-family: var(--font-mono);
    font-size: 0.82rem;
    letter-spacing: 0.04em;
    color: var(--fg);
    line-height: 1.3;
    min-height: 22px;
    display: flex;
    align-items: center;
    transition: color 180ms ease, text-decoration-color 180ms ease;
  }
  .matrix-cell.uncovered {
    color: var(--dim);
    text-decoration: line-through;
    text-decoration-color: var(--dim);
    text-decoration-thickness: 1px;
  }
  .matrix-restore {
    appearance: none;
    background: transparent;
    border: none;
    color: inherit;
    font: inherit;
    letter-spacing: inherit;
    text-align: left;
    text-decoration: inherit;
    text-decoration-color: inherit;
    text-decoration-thickness: inherit;
    padding: 4px 0;
    margin: -4px 0;
    cursor: pointer;
    min-height: 28px;
  }
  .matrix-restore:active {
    color: var(--fg);
  }

  .tweak-controls {
    display: grid;
    grid-template-columns: 1fr;
    gap: var(--space-2);
    margin-top: var(--space-1);
  }
  .tweak-controls .btn {
    min-height: 56px;
    font-size: 1rem;
    padding: var(--space-2) var(--space-3);
  }
  .tweak-go {
    margin-top: var(--space-1);
  }
</style>
