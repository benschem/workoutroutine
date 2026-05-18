<script lang="ts">
  import {
    loadActive,
    clearActive,
    replay,
    computeEffectiveDuration,
    type PersistedSession,
  } from '@/lib/persistence';
  import {
    appendOutcome,
    appendSessionRecord,
    getLastLocation,
    getRecentOutcomes,
    getWorkingWeight,
    setLastWorkedOutAt,
    setWorkingWeight,
  } from '@/lib/storage';
  import { evaluate } from '@/lib/progression';
  import { exerciseBySlug, type Pattern } from '@/data/session';

  type StrengthRow = {
    slug: string;
    name: string;
    weightKg?: number;
    reps: number;
  };

  type MobilityRow = {
    slug: string;
    name: string;
    sets: number;
    workSeconds: number;
  };

  // Display labels for the coverage footer. Trimmed from canonical pattern
  // names so each line stays a single readable row on narrow screens.
  // Duplicated from TweakScreen rather than hoisted — keeping Session 4 code
  // untouched.
  const PATTERN_LABEL: Record<Pattern, string> = {
    squat: 'squat',
    hinge: 'hinge',
    'horizontal push': 'horizontal push',
    pull: 'pull',
    'vertical push': 'vertical push',
    'deep squat position': 'deep squat',
    'single-leg stability': 'single-leg',
    'hip hinge length': 'hip hinge',
    'end-range overhead': 'overhead',
    'spinal segmentation': 'spine',
  };

  let totalMs = $state<number | null>(null);
  let completedCount = $state(0);
  let removedCount = $state(0);
  let hasSession = $state(false);
  let strengthRows = $state<StrengthRow[]>([]);
  let mobilityRows = $state<MobilityRow[]>([]);
  let coveredStrength = $state<Pattern[]>([]);
  let coveredMobility = $state<Pattern[]>([]);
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
    const location = getLastLocation();
    setLastWorkedOutAt(now);
    const entries = buildEntries(persisted, state.completed, location);
    appendSessionRecord({
      at: now,
      location,
      durationMs: totalMs,
      completedCount,
      removedCount,
      entries,
    });
    runProgression(persisted, state.completed, location, now);

    strengthRows = entries.map((entry) => {
      const ex = exerciseBySlug[entry.slug];
      const row: StrengthRow = {
        slug: entry.slug,
        name: ex?.name ?? entry.slug,
        reps: entry.reps,
      };
      if (typeof entry.weightKg === 'number') row.weightKg = entry.weightKg;
      return row;
    });
    mobilityRows = buildMobilityRows(state.completed);
    coveredStrength = coveredPatternsInOrder(state.completed, 'strength');
    coveredMobility = coveredPatternsInOrder(state.completed, 'mobility');

    clearActive();
  });

  function buildEntries(
    persisted: PersistedSession,
    completedSlugs: string[],
    location: 'gym' | 'home'
  ) {
    const actuals = persisted.actuals ?? {};
    const out = [] as { slug: string; weightKg?: number; reps: number }[];
    for (const slug of completedSlugs) {
      const ex = exerciseBySlug[slug];
      if (!ex || ex.reps == null) continue;
      const actual = actuals[slug] ?? {};
      const reps = actual.reps ?? ex.reps;
      const prescribedWeight =
        getWorkingWeight(slug, location) ?? ex.startingWeightKg;
      const weight = actual.weightKg ?? prescribedWeight;
      const entry: { slug: string; weightKg?: number; reps: number } = {
        slug,
        reps,
      };
      if (typeof weight === 'number') entry.weightKg = weight;
      out.push(entry);
    }
    return out;
  }

  function buildMobilityRows(completedSlugs: string[]): MobilityRow[] {
    const out: MobilityRow[] = [];
    for (const slug of completedSlugs) {
      const ex = exerciseBySlug[slug];
      if (!ex || ex.block !== 'mobility') continue;
      out.push({
        slug,
        name: ex.name,
        sets: ex.sets,
        workSeconds: ex.workSeconds,
      });
    }
    return out;
  }

  function coveredPatternsInOrder(
    completedSlugs: string[],
    block: 'strength' | 'mobility'
  ): Pattern[] {
    const seen = new Set<Pattern>();
    const out: Pattern[] = [];
    for (const slug of completedSlugs) {
      const ex = exerciseBySlug[slug];
      if (!ex || ex.block !== block) continue;
      if (seen.has(ex.pattern)) continue;
      seen.add(ex.pattern);
      out.push(ex.pattern);
    }
    return out;
  }

  function runProgression(
    persisted: PersistedSession,
    completedSlugs: string[],
    location: 'gym' | 'home',
    now: number
  ): void {
    const actuals = persisted.actuals ?? {};
    for (const slug of completedSlugs) {
      const ex = exerciseBySlug[slug];
      if (!ex || ex.block !== 'strength' || ex.reps == null) continue;
      const currentWeight =
        getWorkingWeight(slug, location) ?? ex.startingWeightKg;
      const prescription = { weightKg: currentWeight, reps: ex.reps };
      const actual = actuals[slug] ?? {};
      const recent = getRecentOutcomes(slug, location, 2).map((o) => o.outcome);
      const outcome = evaluate(slug, location, prescription, actual, recent);
      if (
        outcome === 'progress' &&
        currentWeight != null &&
        ex.weightIncrementKg != null
      ) {
        setWorkingWeight(slug, location, currentWeight + ex.weightIncrementKg);
      }
      appendOutcome(slug, location, outcome, now);
    }
  }

  function formatDuration(ms: number): string {
    const totalSec = Math.max(0, Math.floor(ms / 1000));
    const min = Math.floor(totalSec / 60);
    const sec = totalSec % 60;
    return `${min}:${String(sec).padStart(2, '0')}`;
  }

  function coverageLine(patterns: Pattern[]): string {
    return patterns.map((p) => `${PATTERN_LABEL[p]} ✓`).join('  ');
  }
</script>

{#if hasSession && totalMs !== null}
  <section class="done-body">
    {#if strengthRows.length === 0 && mobilityRows.length === 0}
      <p class="muted">Nothing completed.</p>
    {/if}

    {#if strengthRows.length > 0}
      <div class="block-heading">
        <h2 class="block-title">Strength</h2>
        <span class="block-rule" aria-hidden="true"></span>
      </div>
      <ul class="recap">
        {#each strengthRows as row (row.slug)}
          <li class="recap-row">
            <span class="recap-name">{row.name}</span>
            <span class="recap-stat">
              {#if row.weightKg != null}{row.weightKg} kg <span
                  class="recap-sep"
                  aria-hidden="true">·</span
                >
              {/if}{row.reps}
            </span>
          </li>
        {/each}
      </ul>
    {/if}

    {#if mobilityRows.length > 0}
      <div class="block-heading">
        <h2 class="block-title">Mobility</h2>
        <span class="block-rule" aria-hidden="true"></span>
      </div>
      <ul class="recap">
        {#each mobilityRows as row (row.slug)}
          <li class="recap-row">
            <span class="recap-name">{row.name}</span>
            <span class="recap-stat">{row.sets} × {row.workSeconds}s</span>
          </li>
        {/each}
      </ul>
    {/if}

    <p class="stats-line">
      <span class="stats-label">Total</span>
      <span class="stats-value">{formatDuration(totalMs)}</span>
      <span class="stats-sep" aria-hidden="true">·</span>
      <span>{completedCount} done</span>
      {#if removedCount > 0}
        <span class="stats-sep" aria-hidden="true">·</span>
        <span>{removedCount} removed</span>
      {/if}
    </p>

    {#if coveredStrength.length > 0 || coveredMobility.length > 0}
      <footer class="coverage">
        <p class="label coverage-label">Coverage</p>
        {#if coveredStrength.length > 0}
          <p class="coverage-line">{coverageLine(coveredStrength)}</p>
        {/if}
        {#if coveredMobility.length > 0}
          <p class="coverage-line">{coverageLine(coveredMobility)}</p>
        {/if}
      </footer>
    {/if}
  </section>
{:else}
  <p class="muted">No active session.</p>
{/if}

<style>
  .done-body {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
  }

  .block-heading {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    margin: var(--space-2) 0 var(--space-1);
  }
  .block-heading:first-child {
    margin-top: 0;
  }
  .block-title {
    font-size: 0.8rem;
    letter-spacing: 0.3em;
    text-transform: uppercase;
    color: var(--muted);
    font-weight: 800;
    margin: 0;
    padding-left: 2px;
  }
  .block-rule {
    flex: 1;
    height: 1px;
    background: var(--border);
  }

  .recap {
    list-style: none;
    margin: 0;
    padding: 0;
  }
  .recap-row {
    display: flex;
    align-items: baseline;
    gap: var(--space-2);
    padding: var(--space-2) 2px;
    border-bottom: 1px solid var(--border);
  }
  .recap-row:last-child {
    border-bottom: none;
  }
  .recap-name {
    flex: 1;
    font-size: 1.0625rem;
    font-weight: 700;
    letter-spacing: -0.01em;
    color: var(--fg);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .recap-stat {
    font-family: var(--font-mono);
    font-size: 1rem;
    font-weight: 600;
    color: var(--fg);
    letter-spacing: -0.01em;
    flex: 0 0 auto;
    white-space: nowrap;
  }
  .recap-sep {
    color: var(--dim);
    padding: 0 2px;
  }

  .stats-line {
    display: flex;
    align-items: baseline;
    flex-wrap: wrap;
    gap: var(--space-2);
    margin: 0;
    padding-top: var(--space-2);
    font-family: var(--font-mono);
    font-size: 0.95rem;
    color: var(--muted);
  }
  .stats-label {
    text-transform: uppercase;
    letter-spacing: 0.2em;
    font-size: 0.72rem;
    font-weight: 800;
  }
  .stats-value {
    color: var(--fg);
    font-weight: 800;
    font-size: 1.25rem;
    letter-spacing: -0.02em;
  }
  .stats-sep {
    color: var(--dim);
  }

  .coverage {
    display: flex;
    flex-direction: column;
    gap: 4px;
    padding-top: var(--space-2);
  }
  .coverage-label {
    color: var(--muted);
    margin: 0;
  }
  .coverage-line {
    margin: 0;
    font-family: var(--font-mono);
    font-size: 0.82rem;
    letter-spacing: 0.04em;
    color: var(--fg);
    line-height: 1.4;
  }
</style>
