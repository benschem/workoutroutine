<script lang="ts">
  import ExerciseList from './ExerciseList.svelte';
  import {
    buildInitialQueue,
    remove as removeFromQueue,
    reorderWithinBlock,
    shuffleBlock,
    type QueueEntry,
  } from '@/lib/queue';
  import { strength, mobility } from '@/data/session';
  import { createActive } from '@/lib/persistence';
  import { unlockAudio } from '@/lib/cues';
  import { link } from '@/lib/link';

  function canonical(): QueueEntry[] {
    return buildInitialQueue(strength, mobility);
  }

  let queue = $state<QueueEntry[]>(canonical());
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
    queue = canonical();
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

  <p class="tweak-hint label">
    Long-press a row to drag · × to remove · strength stays before mobility
  </p>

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
  .tweak-hint {
    text-align: center;
    padding: 4px 8px;
    line-height: 1.6;
    letter-spacing: 0.18em;
  }
  .tweak-go {
    margin-top: var(--space-1);
  }
</style>
