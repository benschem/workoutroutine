<script lang="ts">
  import ExerciseList from './ExerciseList.svelte';
  import { buildInitialQueue, type QueueEntry } from '@/lib/queue';
  import { getLastLocation } from '@/lib/storage';

  // Read location at mount — the page is client:only so localStorage is available.
  let queue = $state<QueueEntry[]>(buildInitialQueue(getLastLocation()));
</script>

<ExerciseList queue={queue} mode="readonly" />
