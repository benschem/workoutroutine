<script lang="ts">
  import type { Exercise } from '@/data/session';
  import { setActual } from '@/lib/persistence';

  type Props = {
    exercise: Exercise;
    currentWeightKg: number | null;
    currentReps: number;
    onDismiss: () => void;
  };

  let { exercise, currentWeightKg, currentReps, onDismiss }: Props = $props();

  const hasWeight = $derived(currentWeightKg != null);
  const increment = $derived(exercise.weightIncrementKg ?? 2.5);

  // Sheet is one-shot: parent destroys and recreates it; props don't update in place.
  // svelte-ignore state_referenced_locally
  let weight = $state(currentWeightKg ?? 0);
  // svelte-ignore state_referenced_locally
  let reps = $state(currentReps);

  function nudgeWeight(delta: number) {
    const next = Math.max(0, weight + delta);
    weight = Math.round(next / increment) * increment;
    weight = Math.round(weight * 1000) / 1000;
  }

  function nudgeReps(delta: number) {
    reps = Math.max(0, reps + delta);
  }

  function save() {
    const value: { weightKg?: number; reps: number } = { reps };
    if (hasWeight) value.weightKg = weight;
    setActual(exercise.slug, value);
    onDismiss();
  }

  function handleBackdropClick(event: MouseEvent) {
    if (event.target === event.currentTarget) onDismiss();
  }

  function handleKey(event: KeyboardEvent) {
    if (event.key === 'Escape') onDismiss();
  }
</script>

<svelte:window onkeydown={handleKey} />

<div class="actual-backdrop" onclick={handleBackdropClick} role="presentation">
  <div
    class="actual-sheet"
    role="dialog"
    aria-modal="true"
    aria-label="Record actuals for {exercise.name}"
  >
    <div class="actual-handle" aria-hidden="true"></div>

    <header class="actual-header">
      <h2 class="h2">{exercise.name}</h2>
    </header>

    {#if hasWeight}
      <section class="stepper-section">
        <p class="label">Today's weight</p>
        <div class="stepper">
          <button
            class="stepper-btn"
            type="button"
            onclick={() => nudgeWeight(-increment)}
            aria-label="Decrease weight">−</button
          >
          <span class="stepper-value">{weight} kg</span>
          <button
            class="stepper-btn"
            type="button"
            onclick={() => nudgeWeight(increment)}
            aria-label="Increase weight">+</button
          >
        </div>
      </section>
    {/if}

    <section class="stepper-section">
      <p class="label">
        Today's reps <span class="label-target">target: {currentReps}</span>
      </p>
      <div class="stepper">
        <button
          class="stepper-btn"
          type="button"
          onclick={() => nudgeReps(-1)}
          aria-label="Decrease reps">−</button
        >
        <span class="stepper-value">{reps}</span>
        <button
          class="stepper-btn"
          type="button"
          onclick={() => nudgeReps(1)}
          aria-label="Increase reps">+</button
        >
      </div>
    </section>

    <button class="btn btn--primary actual-save" type="button" onclick={save}>
      Save
    </button>
  </div>
</div>

<style>
  .actual-backdrop {
    position: fixed;
    inset: 0;
    background: rgba(0, 0, 0, 0.72);
    z-index: 50;
    display: flex;
    align-items: flex-end;
    justify-content: center;
    animation: fade-in 140ms ease;
  }

  .actual-sheet {
    width: 100%;
    max-width: var(--app-max);
    max-height: 90svh;
    overflow-y: auto;
    background: var(--bg);
    border-top: 1px solid var(--border-strong);
    border-radius: var(--radius-shell) var(--radius-shell) 0 0;
    padding: var(--space-2) var(--app-pad-x) var(--space-4);
    padding-bottom: calc(var(--space-4) + env(safe-area-inset-bottom, 0));
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
    animation: slide-up 220ms cubic-bezier(0.2, 0.85, 0.3, 1);
  }

  .actual-handle {
    width: 40px;
    height: 4px;
    background: var(--border-strong);
    border-radius: 2px;
    margin: 4px auto var(--space-1);
    flex: 0 0 auto;
  }

  .actual-header {
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
  }

  .stepper-section {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
  }

  .label-target {
    margin-left: var(--space-2);
    letter-spacing: 0.18em;
    color: var(--dim);
    font-weight: 500;
  }

  .stepper {
    display: grid;
    grid-template-columns: 1fr 2fr 1fr;
    align-items: center;
    gap: var(--space-2);
  }

  .stepper-btn {
    min-height: var(--tap-min);
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    background: var(--surface);
    color: var(--fg);
    font-family: var(--font-mono);
    font-size: 1.4rem;
    font-weight: 700;
    transition:
      background 120ms ease,
      transform 80ms ease;
  }
  .stepper-btn:active {
    transform: scale(0.97);
    background: var(--surface-2);
  }

  .stepper-value {
    text-align: center;
    font-family: var(--font-mono);
    font-size: 1.6rem;
    font-weight: 800;
    letter-spacing: -0.02em;
    font-variant-numeric: tabular-nums;
  }

  .actual-save {
    margin-top: var(--space-1);
  }

  @keyframes fade-in {
    from {
      opacity: 0;
    }
    to {
      opacity: 1;
    }
  }
  @keyframes slide-up {
    from {
      transform: translateY(20%);
    }
    to {
      transform: translateY(0);
    }
  }
</style>
