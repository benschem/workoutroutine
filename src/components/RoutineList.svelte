<script lang="ts">
  import ExerciseList from './ExerciseList.svelte';
  import { buildInitialQueue, type QueueEntry } from '@/lib/queue';
  import { getLastLocation } from '@/lib/storage';

  let queue = $state<QueueEntry[]>(buildInitialQueue(getLastLocation()));
</script>

<ExerciseList queue={queue} mode="readonly" />
