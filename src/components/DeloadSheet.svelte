<script lang="ts">
  import type { Exercise } from '@/data/session';
  import { deloadWeight } from '@/lib/progression';

  type Props = {
    exercise: Exercise;
    currentWeightKg: number;
    onDecision: (taken: boolean) => void;
  };

  let { exercise, currentWeightKg, onDecision }: Props = $props();

  const increment = $derived(exercise.weightIncrementKg ?? 2.5);
  const proposed = $derived(deloadWeight(currentWeightKg, increment));
</script>

<div class="deload-backdrop" role="presentation">
  <div
    class="deload-sheet"
    role="dialog"
    aria-modal="true"
    aria-label="Deload decision for {exercise.name}"
  >
    <p class="deload-message">
      {exercise.name} held at {currentWeightKg} kg for 2 sessions.
    </p>

    <div class="deload-actions">
      <button
        class="btn btn--primary"
        type="button"
        onclick={() => onDecision(true)}
      >
        Deload to {proposed} kg
      </button>
      <button class="btn" type="button" onclick={() => onDecision(false)}>
        Hold at {currentWeightKg} kg
      </button>
    </div>
  </div>
</div>

<style>
  .deload-backdrop {
    position: fixed;
    inset: 0;
    background: rgba(0, 0, 0, 0.78);
    z-index: 60;
    display: flex;
    align-items: flex-end;
    justify-content: center;
    animation: fade-in 140ms ease;
  }

  .deload-sheet {
    width: 100%;
    max-width: var(--app-max);
    background: var(--bg);
    border-top: 1px solid var(--border-strong);
    border-radius: var(--radius-shell) var(--radius-shell) 0 0;
    padding: var(--space-4) var(--app-pad-x);
    padding-bottom: calc(var(--space-4) + env(safe-area-inset-bottom, 0));
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
    animation: slide-up 220ms cubic-bezier(0.2, 0.85, 0.3, 1);
  }

  .deload-message {
    font-size: 1.05rem;
    line-height: 1.4;
    color: var(--fg);
    text-align: center;
  }

  .deload-actions {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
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
