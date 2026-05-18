<script lang="ts">
  import type { Exercise } from '@/data/session';
  import { link } from '@/lib/link';

  type Props = {
    exercise: Exercise;
    onDismiss: () => void;
  };

  let { exercise, onDismiss }: Props = $props();

  const videoFrontHref = $derived(
    exercise.videoFront ? link(exercise.videoFront) : null,
  );
  const videoSideHref = $derived(
    exercise.videoSide ? link(exercise.videoSide) : null,
  );
  const isStubDescription = $derived(exercise.description.startsWith('TODO:'));

  function handleBackdropClick(event: MouseEvent) {
    if (event.target === event.currentTarget) onDismiss();
  }

  function handleKey(event: KeyboardEvent) {
    if (event.key === 'Escape') onDismiss();
  }
</script>

<svelte:window onkeydown={handleKey} />

<div class="peek-backdrop" onclick={handleBackdropClick} role="presentation">
  <div
    class="peek-sheet"
    role="dialog"
    aria-modal="true"
    aria-label={exercise.name}
  >
    <div class="peek-handle" aria-hidden="true"></div>

    <header class="peek-header">
      <p class="label peek-pattern">
        Fills <span class="pattern-badge">{exercise.pattern}</span>
      </p>
      <h2 class="h2">{exercise.name}</h2>
    </header>

    {#if videoFrontHref}
      <div class="asset asset--video">
        <!-- svelte-ignore a11y_media_has_caption -->
        <video src={videoFrontHref} autoplay muted loop playsinline></video>
        {#if videoSideHref}
          <!-- svelte-ignore a11y_media_has_caption -->
          <video src={videoSideHref} autoplay muted loop playsinline></video>
        {/if}
      </div>
    {:else}
      <div class="placeholder placeholder--gif">
        <span class="placeholder-label">{exercise.pattern}</span>
        <span class="placeholder-note">demo</span>
      </div>
    {/if}

    <p class={['peek-prose', isStubDescription && 'todo']}>
      {exercise.description}
    </p>

    {#if exercise.tips.length > 0}
      <section class="peek-section">
        <h3 class="label-section">Tips</h3>
        <ul class="bullets">
          {#each exercise.tips as tip}
            <li class={['bullet', tip.startsWith('TODO:') && 'todo']}>{tip}</li>
          {/each}
        </ul>
      </section>
    {/if}

    {#if exercise.thingsToAvoid.length > 0}
      <section class="peek-section">
        <h3 class="label-section">Avoid</h3>
        <ul class="bullets">
          {#each exercise.thingsToAvoid as item}
            <li class={['bullet', item.startsWith('TODO:') && 'todo']}>
              {item}
            </li>
          {/each}
        </ul>
      </section>
    {/if}

    <button
      class="btn btn--primary peek-close"
      type="button"
      onclick={onDismiss}
    >
      Got it
    </button>
  </div>
</div>

<style>
  .peek-backdrop {
    position: fixed;
    inset: 0;
    background: rgba(0, 0, 0, 0.72);
    z-index: 50;
    display: flex;
    align-items: flex-end;
    justify-content: center;
    animation: fade-in 140ms ease;
  }

  .peek-sheet {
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

  .peek-handle {
    width: 40px;
    height: 4px;
    background: var(--border-strong);
    border-radius: 2px;
    margin: 4px auto var(--space-1);
    flex: 0 0 auto;
  }

  .peek-header {
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
  }
  .peek-pattern {
    display: flex;
    align-items: center;
    gap: var(--space-1);
  }

  .peek-prose {
    line-height: 1.55;
    color: var(--fg);
  }

  .peek-section {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
  }

  .bullets {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
  }
  .bullet {
    position: relative;
    padding-left: var(--space-3);
    line-height: 1.55;
  }
  .bullet::before {
    content: '';
    position: absolute;
    left: 0;
    top: 0.65em;
    width: 10px;
    height: 2px;
    background: var(--accent);
  }

  .peek-close {
    margin-top: 4px;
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
