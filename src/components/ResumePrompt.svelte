<script lang="ts">
  type Props = {
    canResume: boolean;
    phaseText: string;
    exerciseName: string | null;
    timeText: string | null;
    onResume?: () => void;
    onDiscard: () => void;
  };

  let {
    canResume,
    phaseText,
    exerciseName,
    timeText,
    onResume,
    onDiscard,
  }: Props = $props();
</script>

<section class="resume">
  <header class="resume-header">
    <p class="label">In progress</p>
    <h1 class="h1">
      {canResume ? 'Resume session?' : "Session can't resume"}
    </h1>
    {#if !canResume}
      <p class="muted resume-sub">
        The active session is either too old or refers to exercises that no
        longer exist. Discard and start fresh.
      </p>
    {/if}
  </header>

  <div class="resume-card">
    <p class="label">Last phase</p>
    <p class="resume-phase">{phaseText}</p>
    {#if exerciseName}
      <p class="resume-exercise">{exerciseName}</p>
    {/if}
    {#if timeText}
      <p class="muted resume-time">{timeText} remaining</p>
    {/if}
  </div>

  <div class="resume-actions">
    {#if canResume && onResume}
      <button class="btn btn--primary btn--xl" type="button" onclick={onResume}>
        Resume
      </button>
    {/if}
    <button
      class="btn btn--ghost"
      type="button"
      onclick={onDiscard}
    >
      Discard {canResume ? 'and start over' : ''}
    </button>
  </div>
</section>

<style>
  .resume {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
  }

  .resume-header {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
  }
  .resume-sub {
    line-height: 1.5;
    font-size: 0.95rem;
  }

  .resume-card {
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    padding: var(--space-3);
    background: var(--surface);
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
  }
  .resume-phase {
    font-size: 1.1rem;
    letter-spacing: 0.18em;
    text-transform: uppercase;
    font-weight: 800;
  }
  .resume-exercise {
    font-size: 1.5rem;
    font-weight: 800;
    letter-spacing: -0.02em;
    line-height: 1.1;
    margin-top: 4px;
  }
  .resume-time {
    font-family: var(--font-mono);
    font-size: 0.9rem;
    margin-top: var(--space-1);
  }

  .resume-actions {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
  }
</style>
