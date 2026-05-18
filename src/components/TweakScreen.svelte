<script lang="ts">
  import ExerciseList from './ExerciseList.svelte';
  import {
    buildInitialQueue,
    estimateSessionDurationMinutes,
    reorderWithinBlock,
    shuffleBlock,
    type QueueEntry,
  } from '@/lib/queue';
  import { type Block, type Location } from '@/data/session';
  import { createActive } from '@/lib/persistence';
  import { unlockAudio } from '@/lib/cues';
  import { getLastLocation, setLastLocation } from '@/lib/storage';
  import { link } from '@/lib/link';

  let location = $state<Location>(getLastLocation());
  let queue = $state<QueueEntry[]>(buildInitialQueue(location));
  let inactiveSlugs = $state<Set<string>>(new Set());
  let starting = $state(false);

  // Duration reflects what will actually run — exclude greyed-out entries.
  let activeQueue = $derived(queue.filter((entry) => !inactiveSlugs.has(entry.slug)));
  let durationMin = $derived(estimateSessionDurationMinutes(activeQueue));

  function handleReorder(fromIndex: number, toIndex: number) {
    queue = reorderWithinBlock(queue, fromIndex, toIndex);
  }

  function handleToggleInactive(slug: string) {
    const next = new Set(inactiveSlugs);
    if (next.has(slug)) {
      next.delete(slug);
    } else {
      next.add(slug);
    }
    inactiveSlugs = next;
  }

  function handleShuffleBlock(block: Block) {
    queue = shuffleBlock(queue, block);
  }

  function handleReset() {
    queue = buildInitialQueue(location);
    inactiveSlugs = new Set();
  }

  function handleLocation(next: Location) {
    if (next === location) return;
    location = next;
    setLastLocation(next);
    // Flipping is a context switch: reset to canonical order for the new
    // location and drop any prior edits, same effect as Reset.
    queue = buildInitialQueue(next);
    inactiveSlugs = new Set();
  }

  function handleLetsGo() {
    if (activeQueue.length === 0 || starting) return;
    starting = true;

    // Unlock Web Audio inside this user gesture — iOS will keep it usable
    // for the session if it survives in the same browsing context.
    unlockAudio();

    const finalQueue = activeQueue.map((entry) => ({ slug: entry.slug }));
    createActive(finalQueue, Array.from(inactiveSlugs));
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
    inactiveSlugs={inactiveSlugs}
    onReorder={handleReorder}
    onToggleInactive={handleToggleInactive}
    onShuffleBlock={handleShuffleBlock}
  />

  <div class="tweak-controls">
    <button class="btn btn--ghost" type="button" onclick={handleReset}>
      Reset
    </button>
  </div>

  <button
    class="btn btn--primary btn--xl tweak-go"
    type="button"
    onclick={handleLetsGo}
    disabled={activeQueue.length === 0 || starting}
  >
    {#if activeQueue.length === 0}
      Add something first
    {:else}
      <span class="tweak-go-label">Let’s go</span>
      <span class="tweak-go-sep" aria-hidden="true">·</span>
      <span class="tweak-go-duration">~{durationMin} min</span>
    {/if}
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
    display: inline-flex;
    align-items: baseline;
    justify-content: center;
    gap: var(--space-2);
  }
  .tweak-go-sep {
    opacity: 0.45;
    font-weight: 600;
  }
  .tweak-go-duration {
    font-family: var(--font-mono);
    font-size: 0.85em;
    font-weight: 700;
    letter-spacing: -0.01em;
    opacity: 0.75;
  }
</style>
