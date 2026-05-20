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

  // Swipe-down dismissal — only when the sheet is scrolled to the top.
  // Threshold tuned for a deliberate gesture, not an accidental scroll bounce.
  const DISMISS_DISTANCE = 90;
  const DISMISS_VELOCITY = 0.55; // px/ms
  let sheetEl: HTMLDivElement | null = $state(null);
  let dragOffset = $state(0);
  let dragging = $state(false);
  let dragStartY = 0;
  let dragStartT = 0;

  function onTouchStart(event: TouchEvent) {
    if (!sheetEl || sheetEl.scrollTop > 0) return;
    dragStartY = event.touches[0]!.clientY;
    dragStartT = event.timeStamp;
    dragging = true;
  }

  function onTouchMove(event: TouchEvent) {
    if (!dragging) return;
    const dy = event.touches[0]!.clientY - dragStartY;
    if (dy <= 0) {
      dragOffset = 0;
      return;
    }
    dragOffset = dy;
  }

  function onTouchEnd(event: TouchEvent) {
    if (!dragging) return;
    const dy = dragOffset;
    const dt = Math.max(1, event.timeStamp - dragStartT);
    dragging = false;
    if (dy > DISMISS_DISTANCE || dy / dt > DISMISS_VELOCITY) {
      onDismiss();
    } else {
      dragOffset = 0;
    }
  }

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
    bind:this={sheetEl}
    class="peek-sheet"
    class:peek-sheet--dragging={dragging}
    style:transform={dragOffset ? `translateY(${dragOffset}px)` : undefined}
    role="dialog"
    aria-modal="true"
    aria-label={exercise.name}
    ontouchstart={onTouchStart}
    ontouchmove={onTouchMove}
    ontouchend={onTouchEnd}
    ontouchcancel={onTouchEnd}
  >
    <div class="peek-topbar">
      <div class="peek-handle" aria-hidden="true"></div>
      <button
        class="peek-close-btn"
        type="button"
        onclick={onDismiss}
        aria-label="Close"
      >
        <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
          <path
            d="M6 6 L18 18 M18 6 L6 18"
            stroke="currentColor"
            stroke-width="2"
            stroke-linecap="round"
          />
        </svg>
      </button>
    </div>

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
    position: relative;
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
    transition: transform 200ms cubic-bezier(0.2, 0.85, 0.3, 1);
    touch-action: pan-y;
  }
  .peek-sheet--dragging {
    transition: none;
  }

  .peek-topbar {
    position: sticky;
    top: 0;
    z-index: 1;
    margin: 0 calc(-1 * var(--app-pad-x));
    padding: 0 var(--app-pad-x);
    background: var(--bg);
    flex: 0 0 auto;
  }

  .peek-handle {
    width: 40px;
    height: 4px;
    background: var(--border-strong);
    border-radius: 2px;
    margin: 4px auto var(--space-1);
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

  .peek-close-btn {
    position: absolute;
    top: 0;
    right: var(--space-2);
    width: 36px;
    height: 36px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    background: transparent;
    border: none;
    border-radius: var(--radius-md);
    color: var(--fg-dim, var(--fg));
    opacity: 0.7;
    cursor: pointer;
    transition:
      opacity 120ms ease,
      background 120ms ease;
  }
  .peek-close-btn:hover,
  .peek-close-btn:focus-visible {
    opacity: 1;
    background: var(--surface);
  }
  .peek-close-btn:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 2px;
  }
  .peek-close-btn svg {
    width: 18px;
    height: 18px;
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
