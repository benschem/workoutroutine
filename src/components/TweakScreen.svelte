<script lang="ts">
  import ExerciseList from './ExerciseList.svelte';
  import {
    buildInitialQueue,
    remove as removeFromQueue,
    reorderWithinBlock,
    shuffleBlock,
    type QueueEntry,
  } from '@/lib/queue';
  import type { Location } from '@/data/session';
  import { createActive } from '@/lib/persistence';
  import { unlockAudio } from '@/lib/cues';
  import { getLastLocation, setLastLocation } from '@/lib/storage';
  import { link } from '@/lib/link';

  let location = $state<Location>(getLastLocation());
  let queue = $state<QueueEntry[]>(buildInitialQueue(location));
  let removedSlugs = $state<string[]>([]);
  let starting = $state(false);

  function handleReorder(fromIndex: number, toIndex: number) {
    queue = reorderWithinBlock(queue, fromIndex, toIndex);
  }

  function handleRemove(slug: string) {
    queue = removeFromQueue(queue, slug);
    if (!removedSlugs.includes(slug)) {
      removedSlugs = [...removedSlugs, slug];
    }
  }

  function handleShuffle() {
    let next = shuffleBlock(queue, 'strength');
    next = shuffleBlock(next, 'mobility');
    queue = next;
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
  />

  <div class="tweak-controls">
    <button class="btn btn--ghost" type="button" onclick={handleShuffle}>
      Shuffle
    </button>
    <button class="btn btn--ghost" type="button" onclick={handleReset}>
      Reset
    </button>
  </div>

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
  .tweak-controls {
    display: grid;
    grid-template-columns: 1fr 1fr;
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
