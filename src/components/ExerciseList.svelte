<script lang="ts">
  import { tick } from 'svelte';
  import type { QueueEntry } from '@/lib/queue';
  import { exerciseBySlug, type Block } from '@/data/session';

  type Props = {
    queue: QueueEntry[];
    mode?: 'readonly' | 'editable';
    inactiveSlugs?: Set<string>;
    onReorder?: (fromIndex: number, toIndex: number) => void;
    onToggleInactive?: (slug: string) => void;
    onShuffleBlock?: (block: Block) => void;
    onPeek?: (slug: string) => void;
  };

  let {
    queue,
    mode = 'readonly',
    inactiveSlugs,
    onReorder,
    onToggleInactive,
    onShuffleBlock,
    onPeek,
  }: Props = $props();

  const LONG_PRESS_MS = 350;
  const MOVE_CANCEL_PX = 10;

  let draggingSlug = $state<string | null>(null);
  let pressingSlug = $state<string | null>(null);
  let dragOffsetY = $state(0);

  let pressTimer: ReturnType<typeof setTimeout> | null = null;
  let pressStartX = 0;
  let pressStartY = 0;
  let pressTarget: HTMLElement | null = null;
  let pressPointerId: number | null = null;

  const rowEls = new Map<string, HTMLElement>();

  function registerRow(node: HTMLElement, slug: string) {
    rowEls.set(slug, node);
    return {
      destroy() {
        rowEls.delete(slug);
      },
    };
  }

  function cancelPress() {
    if (pressTimer !== null) {
      clearTimeout(pressTimer);
      pressTimer = null;
    }
    pressTarget = null;
    pressPointerId = null;
    pressingSlug = null;
  }

  function endDrag() {
    if (draggingSlug !== null) {
      document.body.style.overflow = '';
    }
    draggingSlug = null;
    dragOffsetY = 0;
    cancelPress();
  }

  function handlePointerDown(event: PointerEvent, slug: string) {
    if (mode !== 'editable') return;
    if ((event.target as HTMLElement).closest('[data-no-drag]')) return;
    if (event.button !== undefined && event.button !== 0) return;
    pressStartX = event.clientX;
    pressStartY = event.clientY;
    pressTarget = event.currentTarget as HTMLElement;
    pressPointerId = event.pointerId;
    const targetForCapture = pressTarget;
    const pointerIdForCapture = pressPointerId;

    // Mouse: drag starts immediately (desktop convention).
    // Touch/pen: 350ms long-press, since the row is also a tap target.
    if (event.pointerType === 'mouse') {
      draggingSlug = slug;
      dragOffsetY = 0;
      try {
        targetForCapture.setPointerCapture(pointerIdForCapture);
      } catch {
        // capture can fail if pointer already gone; ignore.
      }
      document.body.style.overflow = 'hidden';
      return;
    }

    pressingSlug = slug;

    pressTimer = setTimeout(() => {
      pressTimer = null;
      if (targetForCapture && pointerIdForCapture !== null) {
        draggingSlug = slug;
        pressingSlug = null;
        dragOffsetY = 0;
        try {
          targetForCapture.setPointerCapture(pointerIdForCapture);
        } catch {
          // capture can fail if pointer already gone; ignore.
        }
        document.body.style.overflow = 'hidden';
        navigator.vibrate?.(15);
      }
    }, LONG_PRESS_MS);
  }

  async function handlePointerMove(event: PointerEvent) {
    if (mode !== 'editable') return;

    if (draggingSlug === null) {
      if (pressTimer !== null) {
        if (
          Math.abs(event.clientY - pressStartY) > MOVE_CANCEL_PX ||
          Math.abs(event.clientX - pressStartX) > MOVE_CANCEL_PX
        ) {
          cancelPress();
        }
      }
      return;
    }

    if (event.cancelable) event.preventDefault();

    const cursorY = event.clientY;
    const draggedIndex = queue.findIndex((q) => q.slug === draggingSlug);
    if (draggedIndex < 0) return;
    const draggedBlock = queue[draggedIndex]!.block;

    // Target = block-start + (count of siblings whose midpoint is above cursor).
    // This gives the correct insertion index regardless of where the dragged
    // row currently sits — including its own natural slot, where simpler
    // "first row whose mid > cursor" rules misfire and push it the wrong way.
    let blockStartIndex = -1;
    let siblingsAboveCursor = 0;
    for (let i = 0; i < queue.length; i++) {
      if (queue[i]!.block !== draggedBlock) continue;
      if (blockStartIndex === -1) blockStartIndex = i;
      if (queue[i]!.slug === draggingSlug) continue;
      const el = rowEls.get(queue[i]!.slug);
      if (!el) continue;
      const rect = el.getBoundingClientRect();
      const midpoint = rect.top + rect.height / 2;
      if (midpoint < cursorY) siblingsAboveCursor++;
    }
    const targetIndex = blockStartIndex + siblingsAboveCursor;

    if (targetIndex !== draggedIndex) {
      onReorder?.(draggedIndex, targetIndex);
      await tick();
      if (draggingSlug === null) return;
    }

    // Compute absolute offset: subtract current dragOffsetY out of the rect to
    // get the row's natural center, then re-anchor it to the cursor.
    const draggedEl = rowEls.get(draggingSlug);
    if (draggedEl) {
      const rect = draggedEl.getBoundingClientRect();
      const naturalCenter = rect.top + rect.height / 2 - dragOffsetY;
      dragOffsetY = cursorY - naturalCenter;
    }
  }

  function handlePointerEnd() {
    endDrag();
  }
</script>

<svelte:window
  onpointermove={handlePointerMove}
  onpointerup={handlePointerEnd}
  onpointercancel={handlePointerEnd}
/>

<div
  class="exercise-list"
  class:editable={mode === 'editable'}
  class:has-drag={draggingSlug !== null}
  role={mode === 'editable' ? 'list' : undefined}
>
  {#each queue as entry, i (entry.slug)}
    {@const exercise = exerciseBySlug[entry.slug]}
    {@const isBlockBoundary = i === 0 || queue[i - 1]!.block !== entry.block}
    {#if isBlockBoundary}
      <div class="block-heading">
        <h2 class="block-title">{entry.block}</h2>
        <span class="block-rule" aria-hidden="true"></span>
        {#if mode === 'editable' && onShuffleBlock}
          <button
            class="block-shuffle"
            type="button"
            aria-label={`Shuffle ${entry.block} block`}
            onclick={() => onShuffleBlock?.(entry.block)}
          >
            <svg
              viewBox="0 0 20 20"
              width="18"
              height="18"
              aria-hidden="true"
              fill="none"
              stroke="currentColor"
              stroke-width="1.8"
              stroke-linecap="round"
              stroke-linejoin="round"
            >
              <path d="M3 5h3.2l8.6 10H18" />
              <path d="M3 15h3.2l2.4-2.8" />
              <path d="M11.4 7.8L14.8 5H18" />
              <path d="M15.5 2.5L18 5l-2.5 2.5" />
              <path d="M15.5 12.5L18 15l-2.5 2.5" />
            </svg>
          </button>
        {/if}
      </div>
    {/if}

    {#if mode === 'editable'}
      {@const isInactive = inactiveSlugs?.has(entry.slug) ?? false}
      <div
        class="row editable-row"
        class:dragging={draggingSlug === entry.slug}
        class:pressing={pressingSlug === entry.slug}
        class:inactive={isInactive}
        style={draggingSlug === entry.slug
          ? `transform: translateY(${dragOffsetY}px) scale(1.02);`
          : ''}
        role="listitem"
        use:registerRow={entry.slug}
      >
        <span
          class="drag-handle"
          aria-hidden="true"
          onpointerdown={(e) => handlePointerDown(e, entry.slug)}
        >
          <svg viewBox="0 0 20 20" width="20" height="20"
            ><circle cx="5" cy="4" r="1.8" fill="currentColor" /><circle
              cx="15"
              cy="4"
              r="1.8"
              fill="currentColor"
            /><circle cx="5" cy="10" r="1.8" fill="currentColor" /><circle
              cx="15"
              cy="10"
              r="1.8"
              fill="currentColor"
            /><circle cx="5" cy="16" r="1.8" fill="currentColor" /><circle
              cx="15"
              cy="16"
              r="1.8"
              fill="currentColor"
            /></svg
          >
        </span>
        <div class="row-text">
          <span class="row-name">{exercise?.name ?? entry.slug}</span>
          <span class="row-pattern">{exercise?.pattern}</span>
        </div>
        <button
          class="toggle-btn"
          data-no-drag
          aria-label={isInactive
            ? `Add ${exercise?.name ?? entry.slug} back`
            : `Drop ${exercise?.name ?? entry.slug}`}
          aria-pressed={isInactive}
          onclick={() => onToggleInactive?.(entry.slug)}
          type="button"
        >
          <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
            <path
              d="M4 4l8 8M12 4l-8 8"
              stroke="currentColor"
              stroke-width="2"
              stroke-linecap="round"
            />
          </svg>
        </button>
      </div>
    {:else}
      <button
        class="row readonly-row"
        type="button"
        onclick={() => onPeek?.(entry.slug)}
        use:registerRow={entry.slug}
      >
        <div class="row-text">
          <span class="row-name">{exercise?.name ?? entry.slug}</span>
          <span class="row-pattern">{exercise?.pattern}</span>
        </div>
        <span class="row-chevron" aria-hidden="true">
          <svg viewBox="0 0 16 16" width="18" height="18">
            <path
              d="M6 3l5 5-5 5"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              stroke-linecap="round"
              stroke-linejoin="round"
            />
          </svg>
        </span>
      </button>
    {/if}
  {/each}

  {#if queue.length === 0}
    <div class="empty">Nothing left to do today.</div>
  {/if}
</div>

<style>
  .exercise-list {
    display: flex;
    flex-direction: column;
    width: 100%;
  }

  /* Block heading: title + hairline + optional per-block shuffle button.
     Replaces the global .label-section ::after-hairline pattern so we can
     hang an action at the end of the row. Typography matches .label-section. */
  .block-heading {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    margin: var(--space-3) 0 var(--space-2);
  }
  .block-heading:first-child {
    margin-top: 4px;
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
  .block-shuffle {
    width: 44px;
    height: 44px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    color: var(--muted);
    border: 1px solid var(--border);
    border-radius: var(--radius-pill);
    background: transparent;
    flex: 0 0 auto;
    transition:
      color 120ms ease,
      border-color 120ms ease,
      background 120ms ease;
  }
  .block-shuffle:active {
    color: var(--fg);
    border-color: var(--border-strong);
    background: var(--surface-2);
  }

  .row {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    padding: var(--space-2) 2px;
    min-height: var(--tap-min);
    border-bottom: 1px solid var(--border);
    transition: border-color 120ms ease;
  }
  .row:last-child {
    border-bottom: none;
  }

  .readonly-row {
    background: transparent;
    border: none;
    border-bottom: 1px solid var(--border);
    border-radius: 0;
    color: inherit;
    font: inherit;
    text-align: left;
    width: 100%;
    cursor: pointer;
  }
  .readonly-row:last-child {
    border-bottom: none;
  }
  .readonly-row:active .row-name {
    font-weight: 800;
  }

  .editable-row {
    /* Row keeps pan-y so the page can scroll when the user touches anywhere
       outside the drag handle. Drag is initiated only from the handle, which
       has touch-action: none — iOS evaluates touch-action at touchstart, so
       a drag started on the handle is never reinterpreted as a page scroll. */
    touch-action: pan-y;
    user-select: none;
    -webkit-user-select: none;
    transition:
      background 120ms ease,
      padding 120ms ease,
      border-color 120ms ease;
  }
  .editable-row:active .row-name {
    font-weight: 800;
  }
  /* Long-press build-up: row fades to surface-2 just under the 350ms
     threshold so visible tension confirms the press is registering before
     the drag actually arms. Released early → quick fade back via the base
     transition. */
  .editable-row.pressing:not(.dragging) {
    background: var(--surface-2);
    border-bottom-color: transparent;
    border-radius: var(--radius-md);
    padding-left: var(--space-2);
    padding-right: var(--space-2);
    transition:
      background 280ms ease,
      padding 280ms ease,
      border-color 280ms ease;
  }
  .editable-row.dragging {
    background: var(--surface-2);
    border-bottom-color: transparent;
    border-radius: var(--radius-md);
    box-shadow:
      0 16px 32px rgba(0, 0, 0, 0.5),
      0 0 0 1px var(--accent) inset;
    padding-left: var(--space-2);
    padding-right: var(--space-2);
    position: relative;
    z-index: 10;
    transition: none;
  }
  /* Inactive: kept in the list so the user can see what they dropped and
     get it back with one tap. Text dims, name strikes through, × rotates
     to + as a 'restore' cue. */
  .editable-row.inactive .row-name {
    color: var(--dim);
    text-decoration: line-through;
    text-decoration-color: var(--dim);
    text-decoration-thickness: 1px;
  }
  .editable-row.inactive .row-pattern {
    color: var(--dim);
    opacity: 0.7;
  }
  .editable-row.inactive .drag-handle {
    opacity: 0.4;
  }
  .editable-row.inactive .toggle-btn svg {
    transform: rotate(45deg);
  }
  .editable-row .toggle-btn {
    cursor: pointer;
  }
  .has-drag .row:not(.dragging) {
    transition: transform 220ms ease;
  }

  .drag-handle {
    color: var(--muted);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 44px;
    height: 44px;
    flex: 0 0 auto;
    margin-left: -8px;
    cursor: grab;
    /* The only drag-initiating surface. touch-action: none keeps iOS from
       interpreting the gesture as a page scroll mid-drag. */
    touch-action: none;
  }
  .drag-handle:active {
    cursor: grabbing;
  }

  .row-text {
    flex: 1;
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
  }
  .row-name {
    font-size: 1.0625rem;
    font-weight: 700;
    letter-spacing: -0.01em;
    color: var(--fg);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .row-pattern {
    font-family: var(--font-mono);
    font-size: 0.7rem;
    letter-spacing: 0.14em;
    text-transform: uppercase;
    color: var(--dim);
  }

  .row-chevron {
    color: var(--muted);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex: 0 0 auto;
    padding-right: 2px;
  }

  .toggle-btn {
    color: var(--muted);
    width: 44px;
    height: 44px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    border: none;
    background: transparent;
    transition: color 120ms ease;
    flex: 0 0 auto;
  }
  .toggle-btn svg {
    transition: transform 180ms ease;
  }
  .toggle-btn:active {
    color: var(--fg);
  }

  .empty {
    color: var(--muted);
    text-align: center;
    padding: var(--space-4);
    border: 1px dashed var(--border);
    border-radius: var(--radius-md);
    font-size: 0.95rem;
  }
</style>
