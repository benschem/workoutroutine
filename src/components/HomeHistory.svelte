<script lang="ts">
  import {
    deleteSessionRecord,
    getSessionHistory,
    restoreSessionRecord,
    type SessionRecord,
  } from '@/lib/storage';
  import { showToast } from '@/lib/toast.svelte';

  const CADENCE_WINDOW_DAYS = 30;
  const LOG_LIMIT = 12;
  const MS_PER_DAY = 24 * 60 * 60 * 1000;

  let history = $state<SessionRecord[]>(getSessionHistory());
  let editing = $state(false);

  const recentForCadence = $derived.by(() => {
    const cutoff = Date.now() - CADENCE_WINDOW_DAYS * MS_PER_DAY;
    return history.filter((r) => r.at >= cutoff);
  });

  const cadenceSentence = $derived.by(() => {
    if (recentForCadence.length === 0) return null;
    const total = recentForCadence.length;
    const noun = total === 1 ? 'session' : 'sessions';
    return `${total} ${noun} in the last ${CADENCE_WINDOW_DAYS} days.`;
  });

  const logRows = $derived(history.slice(-LOG_LIMIT).reverse());

  $effect(() => {
    if (logRows.length === 0 && editing) editing = false;
  });

  function formatRowDate(at: number): string {
    const d = new Date(at);
    const weekday = d.toLocaleDateString(undefined, { weekday: 'short' });
    const day = d.getDate();
    const month = d.toLocaleDateString(undefined, { month: 'short' });
    return `${weekday} ${day} ${month}`;
  }

  function formatLocation(loc: SessionRecord['location']): string {
    return loc === 'gym' ? 'Gym' : 'Home';
  }

  function formatDuration(ms: number): string {
    const minutes = Math.max(0, Math.round(ms / 60_000));
    return `${minutes} min`;
  }

  function onDelete(row: SessionRecord) {
    deleteSessionRecord(row.at);
    history = history.filter((r) => r.at !== row.at);
    showToast({
      message: 'Session removed',
      actionLabel: 'Undo',
      onAction: () => {
        restoreSessionRecord(row);
        history = getSessionHistory();
      },
    });
  }
</script>

{#if cadenceSentence || logRows.length > 0}
  <hr class="history-divider" aria-hidden="true" />
  <section class="history">
    <div class="history-head">
      {#if cadenceSentence}
        <p class="meta-line cadence">{cadenceSentence}</p>
      {:else}
        <span class="cadence-spacer"></span>
      {/if}
      {#if logRows.length > 0}
        <button
          type="button"
          class="edit-toggle"
          aria-pressed={editing}
          onclick={() => (editing = !editing)}
        >
          {editing ? 'Done' : 'Edit'}
        </button>
      {/if}
    </div>
    {#if logRows.length > 0}
      <ul class="log" class:editing>
        {#each logRows as row (row.at)}
          <li class="log-row">
            <span class="log-date">{formatRowDate(row.at)}</span>
            <span class="log-sep" aria-hidden="true">·</span>
            <span class="log-loc">{formatLocation(row.location)}</span>
            <span class="log-sep" aria-hidden="true">·</span>
            <span class="log-dur">{formatDuration(row.durationMs)}</span>
            {#if editing}
              <button
                type="button"
                class="row-delete"
                aria-label={`Delete ${formatRowDate(row.at)} session`}
                onclick={() => onDelete(row)}
              >
                ×
              </button>
            {/if}
          </li>
        {/each}
      </ul>
    {/if}
  </section>
{/if}

<style>
  .history-divider {
    border: 0;
    height: 1px;
    background: var(--border);
    width: 100%;
    margin: 0 0 var(--space-2);
  }
  .history {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
  }
  .history-head {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    min-height: 28px;
  }
  .cadence {
    margin: 0;
    flex: 1;
    min-width: 0;
  }
  .cadence-spacer {
    flex: 1;
  }
  .edit-toggle {
    flex: 0 0 auto;
    font-family: var(--font-mono);
    font-size: 0.72rem;
    letter-spacing: 0.18em;
    text-transform: uppercase;
    color: var(--muted);
    padding: var(--space-1) var(--space-2);
    border-radius: var(--radius-chip);
    min-height: 32px;
  }
  .edit-toggle[aria-pressed='true'] {
    color: var(--fg);
  }
  .edit-toggle:active {
    color: var(--fg);
  }
  .log {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
  }
  .log-row {
    display: flex;
    align-items: baseline;
    gap: var(--space-2);
    padding: 4px 0;
    font-family: var(--font-mono);
    font-size: 0.82rem;
    color: var(--dim);
    letter-spacing: 0;
  }
  .log-sep {
    color: var(--dim);
    opacity: 0.6;
  }
  .log-date,
  .log-loc,
  .log-dur {
    white-space: nowrap;
  }
  .row-delete {
    margin-left: auto;
    color: var(--danger);
    font-family: var(--font-sans);
    font-size: 1.4rem;
    line-height: 1;
    padding: 0 var(--space-2);
    min-width: 32px;
    min-height: 32px;
    border-radius: var(--radius-chip);
    align-self: center;
  }
  .row-delete:active {
    color: var(--fg);
    background: var(--surface);
  }
</style>
