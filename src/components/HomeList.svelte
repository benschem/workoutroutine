<script lang="ts">
  import ExerciseList from './ExerciseList.svelte';
  import { buildInitialQueue, type QueueEntry } from '@/lib/queue';
  import {
    getLastLocation,
    getSessionHistory,
    sessionsInLastNDays,
    type SessionRecord,
  } from '@/lib/storage';

  // Read location at mount — the page is client:only so localStorage is available.
  let queue = $state<QueueEntry[]>(buildInitialQueue(getLastLocation()));

  const CADENCE_WINDOW_DAYS = 30;
  const LOG_LIMIT = 12;

  const history = $state<SessionRecord[]>(getSessionHistory());
  const recentForCadence = sessionsInLastNDays(CADENCE_WINDOW_DAYS);

  const cadenceSentence = (() => {
    if (recentForCadence.length === 0) return null;
    const total = recentForCadence.length;
    const home = recentForCadence.filter((r) => r.location === 'home').length;
    const gym = total - home;
    const noun = total === 1 ? 'session' : 'sessions';
    return `${total} ${noun} in the last ${CADENCE_WINDOW_DAYS} days — ${home} home, ${gym} gym.`;
  })();

  const logRows = history.slice(-LOG_LIMIT).reverse();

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
</script>

{#if cadenceSentence || logRows.length > 0}
  <section class="history">
    {#if cadenceSentence}
      <p class="meta-line cadence">{cadenceSentence}</p>
    {/if}
    {#if logRows.length > 0}
      <ul class="log">
        {#each logRows as row (row.at)}
          <li class="log-row">
            <span class="log-date">{formatRowDate(row.at)}</span>
            <span class="log-sep" aria-hidden="true">·</span>
            <span class="log-loc">{formatLocation(row.location)}</span>
            <span class="log-sep" aria-hidden="true">·</span>
            <span class="log-dur">{formatDuration(row.durationMs)}</span>
          </li>
        {/each}
      </ul>
    {/if}
  </section>
{/if}

<ExerciseList queue={queue} mode="readonly" />

<style>
  .history {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    margin-bottom: var(--space-3);
  }
  .cadence {
    /* Plain meta text — no emphasis, no color shift. */
    margin: 0;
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
</style>
