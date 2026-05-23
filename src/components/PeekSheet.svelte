<script lang="ts">
  import {
    type Exercise,
    patternRationales,
    swapCandidatesFor,
  } from '@/data/session';
  import { link } from '@/lib/link';
  import { getSessionHistory } from '@/lib/storage';
  import WorkingWeightEditor from './WorkingWeightEditor.svelte';
  import BodyDiagram from './BodyDiagram.svelte';

  type RecentRow = {
    at: number;
    weightKg?: number;
    reps: number;
    location: 'gym' | 'home';
  };

  type Props = {
    exercise: Exercise;
    onDismiss: () => void;
    onSwap?: (slug: string) => void;
  };

  let { exercise, onDismiss, onSwap }: Props = $props();

  const RECENT_LIMIT = 15;

  const videoFrontHref = $derived(
    exercise.videoFront ? link(exercise.videoFront) : null,
  );
  const videoSideHref = $derived(
    exercise.videoSide ? link(exercise.videoSide) : null,
  );
  const isStubDescription = $derived(exercise.description.startsWith('TODO:'));
  const patternRationale = $derived(patternRationales[exercise.pattern]);
  const swapCandidates = $derived(swapCandidatesFor(exercise.slug));

  const specLine = $derived.by(() => {
    if (exercise.block === 'strength' && exercise.reps !== undefined) {
      return `${exercise.sets} × ${exercise.reps} reps`;
    }
    return `${exercise.sets} × ${exercise.workSeconds}s hold`;
  });
  const timingLine = $derived.by(() => {
    if (exercise.block === 'strength') {
      return `~${exercise.workSeconds}s work · ${exercise.restSeconds}s rest between sets`;
    }
    return `${exercise.restSeconds}s rest between holds`;
  });

  let recentRows = $state<RecentRow[]>([]);

  // $effect runs in the browser only, so localStorage access is safe; it also
  // re-runs when the slug changes (e.g. user taps a swap candidate).
  $effect(() => {
    const slug = exercise.slug;
    const rows: RecentRow[] = [];
    for (const record of getSessionHistory()) {
      const entries = record.entries ?? [];
      for (const entry of entries) {
        if (entry.slug === slug) {
          rows.push({
            at: record.at,
            weightKg: entry.weightKg,
            reps: entry.reps,
            location: record.location,
          });
        }
      }
    }
    rows.sort((a, b) => b.at - a.at);
    recentRows = rows.slice(0, RECENT_LIMIT);
  });

  function fmtDate(at: number) {
    const d = new Date(at);
    const month = d.toLocaleDateString(undefined, { month: 'short' });
    const day = String(d.getDate()).padStart(2, ' ');
    return `${month} ${day}`;
  }
  function fmtSpec(weightKg: number | undefined, reps: number) {
    return weightKg != null ? `${weightKg} × ${reps}` : `${reps} reps`;
  }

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

  function handleSwapClick(slug: string) {
    if (onSwap) {
      onSwap(slug);
      sheetEl?.scrollTo({ top: 0, behavior: 'instant' });
    }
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
    <div class="peek-top">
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
      <p class="peek-pattern">
        <span class="pattern-badge">{exercise.pattern}</span>
      </p>
      <h2 class="h2">{exercise.name}</h2>
    </header>

    <section class="peek-spec">
      <p class="h2 peek-spec-line">{specLine}</p>
      <p class="muted peek-timing">{timingLine}</p>
      <WorkingWeightEditor {exercise} />
    </section>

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

    {#if recentRows.length > 0}
      <section class="peek-section">
        <h3 class="label-section">Recent</h3>
        <ul class="recent-list">
          {#each recentRows as row}
            <li class="recent-row">
              <span class="recent-date">{fmtDate(row.at)}</span>
              <span class="recent-spec">{fmtSpec(row.weightKg, row.reps)}</span>
              <span class="recent-loc">{row.location}</span>
            </li>
          {/each}
        </ul>
      </section>
    {/if}

    {#if swapCandidates.length > 0 || exercise.alternates.length > 0}
      <section class="peek-section">
        <h3 class="label-section">Swap candidates</h3>
        <p class="muted swap-intro">
          Other moves that fill <span class="pattern-badge"
            >{exercise.pattern}</span
          >.
        </p>
        <ul class="swaps">
          {#each swapCandidates as c}
            <li class="swap-row">
              {#if onSwap}
                <button
                  class="swap-name swap-name--btn"
                  type="button"
                  onclick={() => handleSwapClick(c.slug)}
                >
                  {c.name}
                </button>
              {:else}
                <span class="swap-name">{c.name}</span>
              {/if}
              <span class="swap-loc">in template</span>
            </li>
          {/each}
          {#each exercise.alternates as alt}
            <li class="swap-row">
              <span class="swap-name">{alt.name}</span>
              <span class="swap-note">{alt.note}</span>
            </li>
          {/each}
        </ul>
      </section>
    {/if}

    <section class="peek-section">
      <h3 class="label-section">Why this pattern</h3>
      <p class="peek-prose">{patternRationale}</p>
    </section>

    <section class="peek-section">
      <h3 class="label-section">Worked regions</h3>
      <BodyDiagram regions={exercise.regions} />
    </section>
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
    overflow-x: hidden;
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

  /* Sticky top row: drag handle centered, close chip on the right. Backdrop
     blur + semi-transparent fill so scrolling text is visible (dimmed and
     blurred) behind it rather than being clipped by a solid bar. */
  .peek-top {
    position: sticky;
    top: 0;
    z-index: 2;
    flex: 0 0 auto;
    margin: 0 calc(-1 * var(--app-pad-x));
    padding: 6px var(--app-pad-x);
    display: grid;
    grid-template-columns: 1fr auto 1fr;
    align-items: center;
    background: rgba(10, 10, 12, 0.55);
    -webkit-backdrop-filter: blur(12px);
    backdrop-filter: blur(12px);
  }

  .peek-handle {
    grid-column: 2;
    width: 40px;
    height: 4px;
    background: var(--border-strong);
    border-radius: 2px;
    justify-self: center;
  }

  .peek-header {
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
  }
  .peek-pattern {
    margin: 0;
    display: flex;
    align-items: center;
  }

  .peek-spec {
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
  }
  .peek-spec-line {
    line-height: 1.05;
    font-family: var(--font-mono);
    letter-spacing: -0.01em;
  }
  .peek-timing {
    font-family: var(--font-mono);
    font-size: 0.85rem;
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

  .recent-list {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
  }
  .recent-row {
    display: grid;
    grid-template-columns: auto 1fr auto;
    align-items: baseline;
    gap: var(--space-2);
    padding: 4px 0;
    font-family: var(--font-mono);
    font-size: 0.82rem;
    color: var(--dim);
    letter-spacing: 0;
  }
  .recent-spec {
    color: var(--fg);
  }
  .recent-loc {
    color: var(--dim);
    opacity: 0.6;
  }

  .swap-intro {
    font-size: 0.9rem;
    display: flex;
    align-items: center;
    gap: var(--space-1);
    flex-wrap: wrap;
  }
  .swaps {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    list-style: none;
    margin: 0;
    padding: 0;
  }
  .swap-row {
    display: flex;
    flex-direction: column;
    gap: 2px;
    padding: var(--space-1) 0;
    border-top: 1px solid var(--border);
  }
  .swap-row:first-child {
    border-top: none;
    padding-top: 0;
  }
  .swap-name {
    font-weight: 700;
    letter-spacing: -0.01em;
    color: var(--fg);
    text-align: left;
  }
  .swap-name--btn {
    background: transparent;
    border: none;
    padding: 0;
    font: inherit;
    cursor: pointer;
    min-height: var(--tap-min);
  }
  .swap-name--btn:active {
    color: var(--accent-work);
  }
  .swap-loc {
    font-family: var(--font-mono);
    font-size: 0.68rem;
    letter-spacing: 0.14em;
    text-transform: uppercase;
    color: var(--accent-work);
    opacity: 0.85;
  }
  .swap-note {
    color: var(--muted);
    font-size: 0.95rem;
    line-height: 1.5;
  }

  .peek-close-btn {
    grid-column: 3;
    justify-self: end;
    width: 32px;
    height: 32px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    background: rgba(255, 255, 255, 0.06);
    border: 1px solid rgba(255, 255, 255, 0.08);
    border-radius: 50%;
    color: var(--fg);
    cursor: pointer;
    transition: background 120ms ease;
  }
  .peek-close-btn:hover,
  .peek-close-btn:focus-visible {
    background: rgba(255, 255, 255, 0.12);
  }
  .peek-close-btn:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 2px;
  }
  .peek-close-btn svg {
    width: 16px;
    height: 16px;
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
