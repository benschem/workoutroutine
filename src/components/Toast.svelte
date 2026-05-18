<script lang="ts">
  import { actToast, toastState } from '@/lib/toast.svelte';
</script>

{#if toastState.current}
  {@const t = toastState.current}
  <div class="toast" role="status" aria-live="polite">
    <span class="toast-msg">{t.message}</span>
    {#if t.actionLabel}
      <button type="button" class="toast-action" onclick={actToast}>
        {t.actionLabel}
      </button>
    {/if}
  </div>
{/if}

<style>
  .toast {
    position: fixed;
    left: var(--space-3);
    right: var(--space-3);
    bottom: calc(var(--space-3) + env(safe-area-inset-bottom, 0px));
    z-index: 100;
    display: flex;
    align-items: center;
    gap: var(--space-2);
    padding: var(--space-2) var(--space-3);
    background: var(--surface-2);
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    color: var(--fg);
    font-size: 0.95rem;
    max-width: calc(var(--app-max) - 2 * var(--space-3));
    margin-inline: auto;
    box-shadow: 0 8px 24px rgba(0, 0, 0, 0.35);
    animation: toast-in 180ms ease-out;
  }
  .toast-msg {
    flex: 1;
    min-width: 0;
  }
  .toast-action {
    flex: 0 0 auto;
    color: var(--accent-work);
    font-family: var(--font-mono);
    font-size: 0.82rem;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    padding: var(--space-1) var(--space-2);
    min-height: 32px;
    border-radius: var(--radius-chip);
  }
  .toast-action:active {
    color: var(--fg);
  }
  @keyframes toast-in {
    from {
      opacity: 0;
      transform: translateY(8px);
    }
    to {
      opacity: 1;
      transform: translateY(0);
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .toast {
      animation: none;
    }
  }
</style>
