<script lang="ts">
  import ExerciseList from './ExerciseList.svelte';
  import PeekSheet from './PeekSheet.svelte';
  import { buildInitialQueue, type QueueEntry } from '@/lib/queue';
  import { getLastLocation } from '@/lib/storage';
  import { exerciseBySlug } from '@/data/session';

  let queue = $state<QueueEntry[]>(buildInitialQueue(getLastLocation()));
  let peekSlug = $state<string | null>(null);

  const peekExercise = $derived(
    peekSlug ? (exerciseBySlug[peekSlug] ?? null) : null,
  );

  function handlePeek(slug: string) {
    peekSlug = slug;
  }
  function closePeek() {
    peekSlug = null;
  }
</script>

<ExerciseList {queue} mode="readonly" onPeek={handlePeek} />

{#if peekExercise}
  <PeekSheet
    exercise={peekExercise}
    onDismiss={closePeek}
    onSwap={handlePeek}
  />
{/if}
