<script lang="ts">
  import { onMount } from 'svelte';
  import type { Exercise, Location } from '@/data/session';
  import {
    getLastLocation,
    getWorkingWeight,
    setWorkingWeight,
  } from '@/lib/storage';

  type Props = {
    exercise: Exercise;
  };

  let { exercise }: Props = $props();

  const supportsWeight = $derived(
    exercise.block === 'strength' && exercise.startingWeightKg != null,
  );
  const increment = $derived(exercise.weightIncrementKg ?? 2.5);

  let ready = $state(false);
  let location = $state<Location>('gym');
  let displayedWeight = $state(0);
  let open = $state(false);
  let draft = $state(0);

  onMount(() => {
    if (!supportsWeight) return;
    location = getLastLocation();
    displayedWeight =
      getWorkingWeight(exercise.slug, location) ?? exercise.startingWeightKg!;
    ready = true;
  });

  function openSheet() {
    draft = displayedWeight;
    open = true;
  }

  function closeSheet() {
    open = false;
  }

  function nudge(delta: number) {
    const next = Math.max(0, draft + delta);
    const snapped = Math.round(next / increment) * increment;
    draft = Math.round(snapped * 1000) / 1000;
  }

  function save() {
    setWorkingWeight(exercise.slug, location, draft);
    displayedWeight = draft;
    open = false;
  }

  function handleBackdropClick(event: MouseEvent) {
    if (event.target === event.currentTarget) closeSheet();
  }

  function handleKey(event: KeyboardEvent) {
    if (open && event.key === 'Escape') closeSheet();
  }
</script>

<svelte:window onkeydown={handleKey} />

{#if supportsWeight && ready}
  <div class="ww-row">
    <span class="ww-label">Working weight</span>
    <span class="ww-value">{displayedWeight} kg</span>
    <button class="ww-edit" type="button" onclick={openSheet}>Edit</button>
  </div>
{/if}

{#if open}
  <div class="ww-backdrop" onclick={handleBackdropClick} role="presentation">
    <div
      class="ww-sheet"
      role="dialog"
      aria-modal="true"
      aria-label="Edit working weight for {exercise.name}"
    >
      <div class="ww-handle" aria-hidden="true"></div>

      <header class="ww-header">
        <h2 class="h2">{exercise.name}</h2>
        <p class="muted ww-location">{location}</p>
      </header>

      <section class="stepper-section">
        <p class="label">Working weight</p>
        <div class="stepper">
          <button
            class="stepper-btn"
            type="button"
            onclick={() => nudge(-increment)}
            aria-label="Decrease weight">−</button
          >
          <span class="stepper-value">{draft} kg</span>
          <button
            class="stepper-btn"
            type="button"
            onclick={() => nudge(increment)}
            aria-label="Increase weight">+</button
          >
        </div>
      </section>

      <button class="btn btn--primary ww-save" type="button" onclick={save}>
        Save
      </button>
    </div>
  </div>
{/if}

<style>
  .ww-row {
    display: flex;
    align-items: baseline;
    gap: var(--space-2);
    font-family: var(--font-mono);
    font-size: 0.85rem;
    color: var(--dim);
  }
  .ww-value {
    color: var(--fg);
    font-variant-numeric: tabular-nums;
  }
  .ww-edit {
    margin-left: auto;
    background: transparent;
    border: none;
    padding: 4px 0;
    color: var(--muted);
    font-family: inherit;
    font-size: inherit;
    text-decoration: underline;
    text-underline-offset: 3px;
    min-height: var(--tap-min);
  }
  .ww-edit:active {
    color: var(--fg);
  }

  .ww-backdrop {
    position: fixed;
    inset: 0;
    background: rgba(0, 0, 0, 0.72);
    z-index: 50;
    display: flex;
    align-items: flex-end;
    justify-content: center;
    animation: fade-in 140ms ease;
  }

  .ww-sheet {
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

  .ww-handle {
    width: 40px;
    height: 4px;
    background: var(--border-strong);
    border-radius: 2px;
    margin: 4px auto var(--space-1);
    flex: 0 0 auto;
  }

  .ww-header {
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
  }
  .ww-location {
    font-family: var(--font-mono);
    font-size: 0.85rem;
    text-transform: lowercase;
  }

  .stepper-section {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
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

  .ww-save {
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
