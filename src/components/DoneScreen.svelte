<script lang="ts">
  import {
    loadActive,
    clearActive,
    replay,
    computeEffectiveDuration,
    type PersistedSession,
  } from '@/lib/persistence';
  import {
    appendSessionRecord,
    getLastLocation,
    setLastWorkedOutAt,
  } from '@/lib/storage';

  let totalMs = $state<number | null>(null);
  let completedCount = $state(0);
  let removedCount = $state(0);
  let hasSession = $state(false);
  let processed = false;

  $effect(() => {
    if (processed) return;
    processed = true;
    const result = loadActive();
    if (result.status === 'none') return;
    const persisted: PersistedSession = result.persisted;
    const state =
      result.status === 'ok' ? result.state : replay(persisted);
    const now = Date.now();
    totalMs = computeEffectiveDuration(persisted, now);
    completedCount = state.completed.length;
    removedCount = persisted.removedSlugs.length;
    hasSession = true;
    setLastWorkedOutAt(now);
    appendSessionRecord({
      at: now,
      location: getLastLocation(),
      durationMs: totalMs,
      completedCount,
      removedCount,
    });
    clearActive();
  });

  function formatDuration(ms: number): string {
    const totalSec = Math.max(0, Math.floor(ms / 1000));
    const min = Math.floor(totalSec / 60);
    const sec = totalSec % 60;
    return `${min}:${String(sec).padStart(2, '0')}`;
  }
</script>

{#if hasSession && totalMs !== null}
  <section class="done-body">
    <div class="stat stat--big">
      <p class="label">Total</p>
      <p class="stat-value stat-value--display">{formatDuration(totalMs)}</p>
    </div>
    <div class="stat-row">
      <div class="stat">
        <p class="label">Done</p>
        <p class="stat-value stat-value--lg">{completedCount}</p>
      </div>
      <div class="stat">
        <p class="label">Removed</p>
        <p class="stat-value stat-value--lg">{removedCount}</p>
      </div>
    </div>
  </section>
{:else}
  <p class="muted">No active session.</p>
{/if}

<style>
  .done-body {
    display: flex;
    flex-direction: column;
    gap: var(--space-4);
  }
  .stat {
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
  }
  .stat-value {
    line-height: 1;
    font-family: var(--font-mono);
    letter-spacing: -0.04em;
    font-weight: 900;
    color: var(--fg);
  }
  .stat-value--display {
    font-size: clamp(4rem, 22vw, 6.5rem);
  }
  .stat-value--lg {
    font-size: clamp(2.5rem, 10vw, 3.5rem);
  }
  .stat-row {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: var(--space-3);
  }
</style>
