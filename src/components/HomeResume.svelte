<script lang="ts">
  import { onMount } from 'svelte';
  import { loadActive, clearActive } from '@/lib/persistence';
  import { msLeft, type Phase, type State } from '@/lib/machine';
  import { exerciseBySlug, type Exercise } from '@/data/session';
  import { link } from '@/lib/link';
  import ResumePrompt from './ResumePrompt.svelte';

  type View = 'hidden' | 'resumable' | 'expired';

  let view = $state<View>('hidden');
  let phaseText = $state('');
  let exerciseName = $state<string | null>(null);
  let timeText = $state<string | null>(null);

  onMount(() => {
    const result = loadActive();
    if (result.status === 'none') {
      // Stale flag (e.g., another tab cleared it). Restore the default home.
      clearActiveSessionFlag();
      view = 'hidden';
      return;
    }
    if (result.status === 'stale' || result.status === 'schemaMismatch') {
      view = 'expired';
      phaseText = 'Expired';
      return;
    }
    view = 'resumable';
    phaseText = phaseLabel(result.state.phase);
    const ex = displayedExercise(result.state);
    exerciseName = ex?.name ?? null;
    timeText = formatMs(Math.max(0, msLeft(result.state, Date.now())));
  });

  function phaseLabel(phase: Phase): string {
    switch (phase.kind) {
      case 'getReady':
        return 'GET READY';
      case 'work':
        return 'WORK';
      case 'restBetweenSets':
        return 'REST';
      case 'restBetweenExercises':
        return 'NEXT UP';
      case 'done':
        return 'DONE';
    }
  }

  function displayedExercise(s: State): Exercise | null {
    const { phase, queue } = s;
    if (phase.kind === 'getReady') {
      return queue.length > 0 ? exerciseBySlug[queue[0]!.slug] ?? null : null;
    }
    if (
      phase.kind === 'work' ||
      phase.kind === 'restBetweenSets' ||
      phase.kind === 'restBetweenExercises'
    ) {
      return exerciseBySlug[queue[phase.queueIndex]!.slug] ?? null;
    }
    return null;
  }

  function formatMs(ms: number): string {
    const totalSec = Math.max(0, Math.ceil(ms / 1000));
    const min = Math.floor(totalSec / 60);
    const sec = totalSec % 60;
    return `${min}:${String(sec).padStart(2, '0')}`;
  }

  function clearActiveSessionFlag() {
    if (typeof document === 'undefined') return;
    document.documentElement.classList.remove('has-active-session');
  }

  function handleResume() {
    // ?resume=1 tells TimerScreen to skip its own prompt — the user has
    // already confirmed once on this banner; re-prompting would be noise.
    window.location.href = link('session?resume=1');
  }

  function handleDiscard() {
    clearActive();
    clearActiveSessionFlag();
    view = 'hidden';
  }
</script>

{#if view === 'resumable'}
  <ResumePrompt
    canResume={true}
    phaseText={phaseText}
    exerciseName={exerciseName}
    timeText={timeText}
    onResume={handleResume}
    onDiscard={handleDiscard}
  />
{:else if view === 'expired'}
  <ResumePrompt
    canResume={false}
    phaseText={phaseText}
    exerciseName={null}
    timeText={null}
    onDiscard={handleDiscard}
  />
{/if}
