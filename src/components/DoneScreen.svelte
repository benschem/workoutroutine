<script lang="ts">
  import {
    loadActive,
    clearActive,
    dropEndSessionEvents,
    replay,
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
  import {
    exerciseBySlug,
    mobilitySlots,
    strengthSlots,
    type Pattern,
  } from '@/data/session';
  import type { State } from '@/lib/machine';
  import { link } from '@/lib/link';

  type SessionEntry = {
    slug: string;
    weightKg?: number;
    reps: number;
    setsCompleted?: number;
  };
  type PendingCommit = {
    persisted: PersistedSession;
    completed: string[];
    location: 'gym' | 'home';
    entries: SessionEntry[];
    didAnything: boolean;
  };

  type StrengthRow = {
    slug: string;
    name: string;
    weightKg?: number;
    sets: number;
    setsCompleted: number;
    reps: number;
  };

  type MobilityRow = {
    slug: string;
    name: string;
    sets: number;
    setsCompleted: number;
    workSeconds: number;
  };

  type PartialInfo = { slug: string; setsCompleted: number };

  // Display labels for the coverage footer. Trimmed from canonical pattern
  // names so each line stays a single readable row on narrow screens.
  // Duplicated from StartScreen rather than hoisted — keeping Session 4 code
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

  const STRENGTH_PATTERNS: Pattern[] = strengthSlots.map((s) => s.pattern);
  const MOBILITY_PATTERNS: Pattern[] = mobilitySlots.map((s) => s.pattern);

  let completedCount = $state(0);
  let removedCount = $state(0);
  let hasSession = $state(false);
  let isEarlyExit = $state(false);
  let strengthRows = $state<StrengthRow[]>([]);
  let mobilityRows = $state<MobilityRow[]>([]);
  let coveredStrength = $state<Pattern[]>([]);
  let coveredMobility = $state<Pattern[]>([]);
  let processed = false;
  let pendingCommit: PendingCommit | null = null;
  let committed = false;

  $effect(() => {
    if (processed) return;
    processed = true;
    const result = loadActive();
    if (result.status === 'none') return;
    const persisted: PersistedSession = result.persisted;
    const state = result.status === 'ok' ? result.state : replay(persisted);
    completedCount = state.completed.length;
    removedCount = persisted.removedSlugs.length;
    hasSession = true;
    const location = getLastLocation();
    // The endSession transition clobbers phase to 'done', losing mid-exercise
    // progress. Replay without it to recover where the user actually stopped.
    const partial = partialFromEvents(persisted);
    const entries = buildEntries(
      persisted,
      state.completed,
      location,
      partial,
    );

    strengthRows = entries.map((entry) => {
      const ex = exerciseBySlug[entry.slug];
      const total = ex?.sets ?? 0;
      const row: StrengthRow = {
        slug: entry.slug,
        name: ex?.name ?? entry.slug,
        sets: total,
        setsCompleted: entry.setsCompleted ?? total,
        reps: entry.reps,
      };
      if (typeof entry.weightKg === 'number') row.weightKg = entry.weightKg;
      return row;
    });
    mobilityRows = buildMobilityRows(state.completed, partial);
    coveredStrength = coveredPatternsInOrder(state.completed, 'strength');
    coveredMobility = coveredPatternsInOrder(state.completed, 'mobility');

    const didAnything = state.completed.length > 0 || partial != null;
    pendingCommit = {
      persisted,
      completed: state.completed,
      location,
      entries,
      didAnything,
    };
    isEarlyExit = persisted.events.some((e) => e.action.type === 'endSession');

    // Natural finish commits progression + history immediately; an early exit
    // waits for the user to choose Resume or Finish.
    if (!isEarlyExit) commit();
  });

  function partialFromEvents(persisted: PersistedSession): PartialInfo | null {
    const filtered = persisted.events.filter(
      (e) => e.action.type !== 'endSession',
    );
    if (filtered.length === persisted.events.length) return null;
    const preEnd = replay({ ...persisted, events: filtered });
    return partialFromState(preEnd);
  }

  function partialFromState(state: State): PartialInfo | null {
    const { phase, queue } = state;
    let slug: string | undefined;
    let setsCompleted = 0;
    if (phase.kind === 'work') {
      slug = queue[phase.queueIndex]?.slug;
      setsCompleted = phase.setNumber - 1;
    } else if (phase.kind === 'restBetweenSets') {
      slug = queue[phase.queueIndex]?.slug;
      setsCompleted = phase.setNumber;
    }
    if (!slug || setsCompleted <= 0) return null;
    return { slug, setsCompleted };
  }

  function commit(): void {
    if (committed || !pendingCommit) return;
    committed = true;
    const { persisted, completed, location, entries, didAnything } =
      pendingCommit;
    // Zero work performed — leave no trace: no history row, no "Rest" timer
    // reset on home, no weight progression. Just clear the active session.
    if (didAnything) {
      const now = Date.now();
      setLastWorkedOutAt(now);
      appendSessionRecord({
        at: now,
        location,
        completedCount,
        removedCount,
        entries,
      });
      runProgression(persisted, completed, location, now);
    }
    clearActive();
  }

  function handleResume() {
    if (committed) return;
    dropEndSessionEvents();
    window.location.href = link('session?resume=1');
  }

  function handleFinish() {
    commit();
    window.location.href = link();
  }

  function buildEntries(
    persisted: PersistedSession,
    completedSlugs: string[],
    location: 'gym' | 'home',
    partial: PartialInfo | null,
  ): SessionEntry[] {
    const actuals = persisted.actuals ?? {};
    const out: SessionEntry[] = [];
    const append = (slug: string, setsCompleted?: number) => {
      const ex = exerciseBySlug[slug];
      if (!ex || ex.reps == null) return;
      const actual = actuals[slug] ?? {};
      const reps = actual.reps ?? ex.reps;
      const prescribedWeight =
        getWorkingWeight(slug, location) ?? ex.startingWeightKg;
      const weight = actual.weightKg ?? prescribedWeight;
      const entry: SessionEntry = { slug, reps };
      if (typeof weight === 'number') entry.weightKg = weight;
      if (setsCompleted != null) entry.setsCompleted = setsCompleted;
      out.push(entry);
    };
    for (const slug of completedSlugs) append(slug);
    if (partial) append(partial.slug, partial.setsCompleted);
    return out;
  }

  function buildMobilityRows(
    completedSlugs: string[],
    partial: PartialInfo | null,
  ): MobilityRow[] {
    const out: MobilityRow[] = [];
    const append = (slug: string, setsCompleted?: number) => {
      const ex = exerciseBySlug[slug];
      if (!ex || ex.block !== 'mobility') return;
      out.push({
        slug,
        name: ex.name,
        sets: ex.sets,
        setsCompleted: setsCompleted ?? ex.sets,
        workSeconds: ex.workSeconds,
      });
    };
    for (const slug of completedSlugs) append(slug);
    if (partial) append(partial.slug, partial.setsCompleted);
    return out;
  }

  function coveredPatternsInOrder(
    completedSlugs: string[],
    block: 'strength' | 'mobility',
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
    now: number,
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

</script>

{#if hasSession}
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
          {@const partial = row.setsCompleted < row.sets}
          <li class="recap-row">
            <span class="recap-name">{row.name}</span>
            <span class="recap-stat">
              {#if row.weightKg != null}{row.weightKg} kg
                <span class="recap-sep" aria-hidden="true">·</span>
              {/if}{#if partial}{row.setsCompleted}/{row.sets}{:else}{row.sets}{/if} × {row.reps}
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
          {@const partial = row.setsCompleted < row.sets}
          <li class="recap-row">
            <span class="recap-name">{row.name}</span>
            <span class="recap-stat">
              {#if partial}{row.setsCompleted}/{row.sets}{:else}{row.sets}{/if} × {row.workSeconds}s
            </span>
          </li>
        {/each}
      </ul>
    {/if}

    <p class="stats-line">
      <span>{completedCount} done</span>
      {#if removedCount > 0}
        <span class="stats-sep" aria-hidden="true">·</span>
        <span>{removedCount} removed</span>
      {/if}
    </p>

    {#if coveredStrength.length > 0 || coveredMobility.length > 0}
      <footer class="coverage">
        <p class="label coverage-label">Coverage</p>
        <p class="coverage-line">
          {#each STRENGTH_PATTERNS as p (p)}
            {@const covered = coveredStrength.includes(p)}
            <span class="coverage-pattern" class:is-missed={!covered}>
              {PATTERN_LABEL[p]}{#if covered} ✓{/if}
            </span>
          {/each}
        </p>
        <p class="coverage-line">
          {#each MOBILITY_PATTERNS as p (p)}
            {@const covered = coveredMobility.includes(p)}
            <span class="coverage-pattern" class:is-missed={!covered}>
              {PATTERN_LABEL[p]}{#if covered} ✓{/if}
            </span>
          {/each}
        </p>
      </footer>
    {/if}
  </section>

  {#if isEarlyExit}
    <div class="btn-row mt-auto">
      <button type="button" class="btn btn--ghost btn--xl" onclick={handleResume}>
        Resume
      </button>
      <button type="button" class="btn btn--primary btn--xl" onclick={handleFinish}>
        Finish
      </button>
    </div>
  {:else}
    <a href={link()} class="btn btn--primary btn--xl mt-auto">Back to home</a>
  {/if}
{:else}
  <p class="muted">No active session.</p>
  <a href={link()} class="btn btn--primary btn--xl mt-auto">Back to home</a>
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
    display: flex;
    flex-wrap: wrap;
    column-gap: var(--space-2);
    row-gap: 2px;
    font-family: var(--font-mono);
    font-size: 0.82rem;
    letter-spacing: 0.04em;
    color: var(--fg);
    line-height: 1.4;
  }
  .coverage-pattern.is-missed {
    color: var(--dim);
    text-decoration: line-through;
  }
</style>
