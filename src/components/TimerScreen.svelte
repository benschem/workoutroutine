<script lang="ts">
  import { onMount, onDestroy } from 'svelte';
  import {
    reduce,
    msLeft,
    isPaused,
    type Action,
    type Phase,
    type PersistableAction,
    type State,
  } from '@/lib/machine';
  import {
    loadActive,
    appendEvent,
    clearActive,
    readActuals,
    setActual,
  } from '@/lib/persistence';
  import { exerciseBySlug, type Exercise } from '@/data/session';
  import {
    getLastLocation,
    getRecentOutcomes,
    getWorkingWeight,
    setWorkingWeight,
  } from '@/lib/storage';
  import { deloadWeight } from '@/lib/progression';
  import {
    resumeAudio,
    cueWorkEnd,
    cueRestEnd,
    cueCountdownTick,
    cueDone,
    hapticTransition,
    hapticCountdown,
    hapticDone,
    acquireWakeLock,
    reacquireWakeLock,
    releaseWakeLock,
  } from '@/lib/cues';
  import { link } from '@/lib/link';
  import PeekSheet from './PeekSheet.svelte';
  import ActualSheet from './ActualSheet.svelte';
  import DeloadSheet from './DeloadSheet.svelte';
  import ResumePrompt from './ResumePrompt.svelte';

  type View = 'loading' | 'prompt' | 'timer' | 'redirecting';

  let view = $state<View>('loading');
  let machineState = $state<State | null>(null);
  let nowMs = $state(Date.now());
  let canResume = $state(true);
  let promptPhaseText = $state('');
  let promptExerciseName = $state<string | null>(null);
  let promptTimeText = $state<string | null>(null);
  let peekOpen = $state(false);
  let actualOpen = $state(false);
  let deloadOpen = $state(false);
  let deloadContext = $state<{ slug: string; weightKg: number } | null>(null);
  let endConfirming = $state(false);

  const deloadCheckedSlugs = new Set<string>();

  let rafHandle: number | null = null;
  let endConfirmTimeout: ReturnType<typeof setTimeout> | null = null;
  let prevMsLeft = Infinity;
  let listenersAttached = false;
  let finishing = false;
  let countdownEl: HTMLElement | null = null;

  // ---------------- Lifecycle ----------------

  onMount(() => {
    const result = loadActive();
    if (result.status === 'none') {
      view = 'redirecting';
      window.location.replace(link('start'));
      return;
    }
    if (result.status === 'stale' || result.status === 'schemaMismatch') {
      canResume = false;
      promptPhaseText = 'Expired';
      promptExerciseName = null;
      promptTimeText = null;
      view = 'prompt';
      return;
    }
    machineState = result.state;
    // The home-screen resume banner already confirmed the user's intent;
    // ?resume=1 tells us to skip the in-page prompt and pick up directly.
    const params = new URLSearchParams(window.location.search);
    const skipPrompt = params.get('resume') === '1';
    if (result.persisted.events.length === 0 || skipPrompt) {
      if (machineState.phase.kind === 'done') {
        finishSession();
        return;
      }
      startTimer();
    } else {
      canResume = true;
      promptPhaseText = phaseLabel(machineState.phase);
      const ex = displayedExercise(machineState);
      promptExerciseName = ex?.name ?? null;
      promptTimeText = formatMs(Math.max(0, msLeft(machineState, Date.now())));
      view = 'prompt';
    }
  });

  onDestroy(() => {
    stopRaf();
    detachListeners();
    if (endConfirmTimeout !== null) {
      clearTimeout(endConfirmTimeout);
      endConfirmTimeout = null;
    }
    void releaseWakeLock();
  });

  // ---------------- Display helpers ----------------

  function phaseLabel(phase: Phase): string {
    switch (phase.kind) {
      case 'getReady':
        return 'GET READY';
      case 'work':
        return 'WORK';
      case 'restBetweenSets':
        return 'REST';
      case 'restBetweenExercises':
        return 'NEXT UP';
      case 'done':
        return 'DONE';
    }
  }

  function phaseAccent(
    phase: Phase,
  ): 'phase-work' | 'phase-rest' | 'phase-warn' | '' {
    switch (phase.kind) {
      case 'getReady':
        return 'phase-warn';
      case 'work':
        return 'phase-work';
      case 'restBetweenSets':
      case 'restBetweenExercises':
        return 'phase-rest';
      case 'done':
        return '';
    }
  }

  function displayedExercise(s: State): Exercise | null {
    const { phase, queue } = s;
    if (phase.kind === 'getReady') {
      return queue.length > 0 ? (exerciseBySlug[queue[0]!.slug] ?? null) : null;
    }
    if (
      phase.kind === 'work' ||
      phase.kind === 'restBetweenSets' ||
      phase.kind === 'restBetweenExercises'
    ) {
      return exerciseBySlug[queue[phase.queueIndex]!.slug] ?? null;
    }
    return null;
  }

  type DotsInfo = {
    total: number;
    completedCount: number;
    activeIndex: number | null;
  };

  function setDotsInfo(s: State): DotsInfo | null {
    const ex = displayedExercise(s);
    if (!ex) return null;
    const { phase } = s;
    if (phase.kind === 'getReady') {
      return { total: ex.sets, completedCount: 0, activeIndex: null };
    }
    if (phase.kind === 'work') {
      return {
        total: ex.sets,
        completedCount: phase.setNumber - 1,
        activeIndex: phase.setNumber - 1,
      };
    }
    if (phase.kind === 'restBetweenSets') {
      return {
        total: ex.sets,
        completedCount: phase.setNumber,
        activeIndex: null,
      };
    }
    if (phase.kind === 'restBetweenExercises') {
      return { total: ex.sets, completedCount: 0, activeIndex: null };
    }
    return null;
  }

  function setDotsLabel(info: DotsInfo, s: State): string {
    const { phase } = s;
    if (phase.kind === 'work') {
      return `Set ${phase.setNumber} of ${info.total} in progress`;
    }
    if (phase.kind === 'restBetweenSets') {
      return `Set ${phase.setNumber} of ${info.total} complete`;
    }
    return `${info.total} sets ahead`;
  }

  function nextExerciseName(s: State): string | null {
    const { phase, queue } = s;
    if (phase.kind !== 'restBetweenSets') return null;
    const next = queue[phase.queueIndex + 1];
    if (!next) return null;
    return exerciseBySlug[next.slug]?.name ?? null;
  }

  function repsText(s: State): string | null {
    const ex = displayedExercise(s);
    if (!ex) return null;
    if (s.phase.kind === 'work') {
      if (ex.block === 'strength' && ex.reps !== undefined) {
        return `${ex.reps} reps`;
      }
      return 'hold';
    }
    return null;
  }

  function weightText(s: State): string | null {
    const ex = displayedExercise(s);
    if (!ex || ex.block !== 'strength') return null;
    if (s.phase.kind !== 'work') return null;
    const location = getLastLocation();
    const kg = getWorkingWeight(ex.slug, location) ?? ex.startingWeightKg;
    if (kg == null) return null;
    return `${kg} kg`;
  }

  function formatMs(ms: number): string {
    const totalSec = Math.max(0, Math.ceil(ms / 1000));
    const min = Math.floor(totalSec / 60);
    const sec = totalSec % 60;
    return `${min}:${String(sec).padStart(2, '0')}`;
  }

  // ---------------- Reactive derivations ----------------

  const exercise = $derived(
    machineState ? displayedExercise(machineState) : null,
  );
  const exerciseName = $derived(exercise?.name ?? '');
  const exercisePattern = $derived(exercise?.pattern ?? '');
  const phaseText = $derived(
    machineState ? phaseLabel(machineState.phase) : '',
  );
  const phaseClass = $derived(
    machineState ? phaseAccent(machineState.phase) : '',
  );
  const dots = $derived(machineState ? setDotsInfo(machineState) : null);
  const dotsLabel = $derived(
    dots && machineState ? setDotsLabel(dots, machineState) : '',
  );
  const upNextName = $derived(
    machineState ? nextExerciseName(machineState) : null,
  );
  const reps = $derived(machineState ? repsText(machineState) : null);
  const weight = $derived(machineState ? weightText(machineState) : null);
  const timeText = $derived(
    machineState ? formatMs(Math.max(0, msLeft(machineState, nowMs))) : '0:00',
  );
  const paused = $derived(machineState ? isPaused(machineState) : false);
  const blockedAvailable = $derived(
    machineState !== null &&
      (machineState.phase.kind === 'work' ||
        machineState.phase.kind === 'restBetweenSets') &&
      machineState.phase.queueIndex < machineState.queue.length - 1,
  );
  const specTappable = $derived(
    machineState !== null &&
      exercise !== null &&
      exercise.block === 'strength' &&
      (machineState.phase.kind === 'getReady' ||
        machineState.phase.kind === 'work' ||
        machineState.phase.kind === 'restBetweenSets'),
  );

  // Fire the deload sheet the first time we land on a strength exercise this
  // session whose most recent outcome was 'deload-suggested' — unless the user
  // already decided (persisted in actuals so refresh doesn't re-prompt).
  $effect(() => {
    if (view !== 'timer') return;
    if (!exercise || exercise.block !== 'strength') return;
    const slug = exercise.slug;
    if (deloadCheckedSlugs.has(slug)) return;
    deloadCheckedSlugs.add(slug);
    const location = getLastLocation();
    const actuals = readActuals();
    if (actuals[slug]?.deloadDecision) return;
    const recent = getRecentOutcomes(slug, location, 1);
    if (recent[0]?.outcome !== 'deload-suggested') return;
    const currentWeight =
      getWorkingWeight(slug, location) ?? exercise.startingWeightKg;
    if (currentWeight == null) return;
    deloadContext = { slug, weightKg: currentWeight };
    deloadOpen = true;
  });

  // ---------------- rAF tick loop ----------------

  function startRaf() {
    if (rafHandle !== null) return;
    if (typeof window === 'undefined') return;
    const loop = () => {
      rafHandle = null;
      tick();
      if (
        view === 'timer' &&
        machineState !== null &&
        machineState.phase.kind !== 'done' &&
        !isPaused(machineState) &&
        document.visibilityState === 'visible'
      ) {
        rafHandle = requestAnimationFrame(loop);
      }
    };
    rafHandle = requestAnimationFrame(loop);
  }

  function stopRaf() {
    if (rafHandle !== null && typeof window !== 'undefined') {
      cancelAnimationFrame(rafHandle);
    }
    rafHandle = null;
  }

  function tick() {
    if (!machineState) return;
    const at = Date.now();
    nowMs = at;
    const prev = machineState;
    const next = reduce(prev, { type: 'tick' }, at);
    if (next !== prev) {
      handleTransition(prev, next, at);
      machineState = next;
    }
    detectCountdown(machineState, at);
    updateTitle(machineState, at);
    if (machineState.phase.kind === 'done') {
      finishSession();
    }
  }

  // ---------------- Dispatch (persisted) ----------------

  function dispatch(action: PersistableAction) {
    if (!machineState) return;
    const at = Date.now();
    const prev = machineState;
    const next = reduce(prev, action, at);
    if (next === prev) return; // no-op (e.g., Blocked on last exercise)
    appendEvent(action, at);
    nowMs = at;
    handleTransition(prev, next, at);
    machineState = next;
    detectCountdown(machineState, at);
    updateTitle(machineState, at);
    if (machineState.phase.kind === 'done') {
      finishSession();
      return;
    }
    // Re-arm the rAF loop in case togglePause/etc. just unfroze it.
    if (
      view === 'timer' &&
      !isPaused(machineState) &&
      document.visibilityState === 'visible'
    ) {
      startRaf();
    }
  }

  function handleTransition(prev: State, next: State, at: number) {
    prevMsLeft = msLeft(next, at);
    if (next.phase.kind === prev.phase.kind) return;
    if (next.phase.kind === 'done') {
      // finishSession owns done cues
      return;
    }
    if (next.phase.kind === 'work') {
      cueRestEnd();
      hapticTransition();
      return;
    }
    if (prev.phase.kind === 'work') {
      cueWorkEnd();
      hapticTransition();
      return;
    }
    hapticTransition();
  }

  function detectCountdown(s: State, at: number) {
    if (s.phase.kind === 'done') return;
    if (isPaused(s)) return;
    if (s.phase.kind === 'work' && s.hiddenAt !== null) return;
    const cur = msLeft(s, at);
    for (const threshold of [3000, 2000, 1000]) {
      if (prevMsLeft > threshold && cur <= threshold && cur > 0) {
        cueCountdownTick();
        hapticCountdown();
        pulseCountdown();
      }
    }
    prevMsLeft = cur;
  }

  function pulseCountdown() {
    const el = countdownEl;
    if (!el) return;
    el.classList.remove('is-pulsing');
    // Force a reflow so removing+adding the class actually restarts the animation.
    void el.offsetWidth;
    el.classList.add('is-pulsing');
  }

  function updateTitle(s: State, at: number) {
    const ms = Math.max(0, msLeft(s, at));
    const time = formatMs(ms);
    const phase = phaseLabel(s.phase);
    const ex = displayedExercise(s);
    document.title = ex
      ? `${time} · ${phase} · ${ex.name}`
      : `${time} · ${phase}`;
  }

  // ---------------- Visibility / pagehide handling ----------------

  function setHidden(hidden: boolean) {
    if (view !== 'timer') return;
    dispatch({ type: 'visibilityChange', hidden });
    if (hidden) {
      stopRaf();
    } else {
      resumeAudio();
      void reacquireWakeLock();
      startRaf();
    }
  }

  function handleVisibilityChange() {
    setHidden(document.visibilityState === 'hidden');
  }

  function handlePageHide() {
    setHidden(true);
  }

  function handlePageShow() {
    setHidden(false);
  }

  function handleBeforeUnload() {
    void releaseWakeLock();
  }

  function attachListeners() {
    if (listenersAttached) return;
    listenersAttached = true;
    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('pagehide', handlePageHide);
    window.addEventListener('pageshow', handlePageShow);
    window.addEventListener('beforeunload', handleBeforeUnload);
  }

  function detachListeners() {
    if (!listenersAttached) return;
    listenersAttached = false;
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    }
    if (typeof window !== 'undefined') {
      window.removeEventListener('pagehide', handlePageHide);
      window.removeEventListener('pageshow', handlePageShow);
      window.removeEventListener('beforeunload', handleBeforeUnload);
    }
  }

  // ---------------- Start / end ----------------

  function startTimer() {
    if (!machineState) return;
    view = 'timer';
    const at = Date.now();
    prevMsLeft = msLeft(machineState, at);
    nowMs = at;
    void acquireWakeLock();
    attachListeners();
    updateTitle(machineState, at);
    startRaf();
  }

  function finishSession() {
    if (finishing) return;
    finishing = true;
    cueDone();
    hapticDone();
    stopRaf();
    detachListeners();
    void releaseWakeLock();
    if (endConfirmTimeout !== null) {
      clearTimeout(endConfirmTimeout);
      endConfirmTimeout = null;
    }
    view = 'redirecting';
    window.location.assign(link('done'));
  }

  // ---------------- Handlers ----------------

  function handleResume() {
    // Re-load to account for time elapsed during the prompt
    const result = loadActive();
    if (result.status !== 'ok') {
      // Edge case: log went stale or schema changed while prompt was up
      view = 'redirecting';
      clearActive();
      window.location.replace(link('start'));
      return;
    }
    machineState = result.state;
    if (machineState.phase.kind === 'done') {
      // Replay says we're already done — go straight to done screen
      finishSession();
      return;
    }
    startTimer();
  }

  function handleDiscard() {
    view = 'redirecting';
    clearActive();
    window.location.replace(link('start'));
  }

  function openPeek() {
    if (!exercise) return;
    peekOpen = true;
  }

  function closePeek() {
    peekOpen = false;
  }

  function openActual() {
    if (!exercise || exercise.block !== 'strength') return;
    actualOpen = true;
  }

  function closeActual() {
    actualOpen = false;
  }

  function handleDeloadDecision(taken: boolean) {
    if (!deloadContext) {
      deloadOpen = false;
      return;
    }
    const { slug, weightKg } = deloadContext;
    const ex = exerciseBySlug[slug];
    const location = getLastLocation();
    if (taken && ex?.weightIncrementKg != null) {
      const next = deloadWeight(weightKg, ex.weightIncrementKg);
      setWorkingWeight(slug, location, next);
      setActual(slug, { deloadDecision: 'taken' });
    } else {
      setActual(slug, { deloadDecision: 'declined' });
    }
    deloadOpen = false;
    deloadContext = null;
  }

  function handleEndClick() {
    if (endConfirming) {
      if (endConfirmTimeout !== null) {
        clearTimeout(endConfirmTimeout);
        endConfirmTimeout = null;
      }
      endConfirming = false;
      dispatch({ type: 'endSession' });
      return;
    }
    endConfirming = true;
    endConfirmTimeout = setTimeout(() => {
      endConfirming = false;
      endConfirmTimeout = null;
    }, 2500);
  }
</script>

{#if view === 'prompt'}
  <ResumePrompt
    {canResume}
    phaseText={promptPhaseText}
    exerciseName={promptExerciseName}
    timeText={promptTimeText}
    onResume={canResume ? handleResume : undefined}
    onDiscard={handleDiscard}
  />
{:else if view === 'timer' && machineState}
  <div class="timer {phaseClass}" class:paused>
    <header class="timer-top">
      <button
        class="end-btn"
        class:end-btn--confirming={endConfirming}
        type="button"
        onclick={handleEndClick}
      >
        {endConfirming ? 'Tap to confirm' : '✕ End'}
      </button>
    </header>

    <section class="timer-body">
      <p class="phase-chip">{phaseText}</p>

      <button class="exercise-btn" type="button" onclick={openPeek}>
        <span class="exercise-name">{exerciseName}</span>
        <span class="peek-icon" aria-hidden="true">
          <svg viewBox="0 0 20 20" width="22" height="22">
            <circle
              cx="10"
              cy="10"
              r="8.5"
              fill="none"
              stroke="currentColor"
              stroke-width="1.5"
            />
            <circle cx="10" cy="6" r="1.2" fill="currentColor" />
            <path
              d="M10 9v6"
              stroke="currentColor"
              stroke-width="1.8"
              stroke-linecap="round"
            />
          </svg>
        </span>
      </button>

      {#if dots}
        {#if specTappable}
          <button
            class="set-row set-row--btn"
            type="button"
            onclick={openActual}
            aria-label="{dotsLabel} — tap to edit"
          >
            <span class="set-dots" aria-hidden="true">
              {#each Array(dots.total) as _, i}
                <span
                  class="set-dot"
                  class:is-done={i < dots.completedCount &&
                    dots.activeIndex !== i}
                  class:is-active={dots.activeIndex === i}
                ></span>
              {/each}
            </span>
            <span class="set-row-chev" aria-hidden="true">▾</span>
          </button>
        {:else}
          <p class="set-row" aria-label={dotsLabel}>
            <span class="set-dots" aria-hidden="true">
              {#each Array(dots.total) as _, i}
                <span
                  class="set-dot"
                  class:is-done={i < dots.completedCount &&
                    dots.activeIndex !== i}
                  class:is-active={dots.activeIndex === i}
                ></span>
              {/each}
            </span>
          </p>
        {/if}
      {/if}

      {#if reps || weight}
        <p class="rep-line">
          {#if weight}
            <span class="rep-weight">{weight}</span>
          {/if}
          {#if weight && reps}
            <span class="meta-sep">·</span>
          {/if}
          {#if reps}
            <span class="rep-reps">{reps}</span>
          {/if}
        </p>
      {/if}

      <p class="countdown" aria-live="polite" bind:this={countdownEl}>
        {timeText}
      </p>

      {#if upNextName}
        <p class="up-next" aria-label="Up next: {upNextName}">
          <span class="up-next-label">Up next</span>
          <span class="up-next-name">{upNextName}</span>
        </p>
      {/if}

      {#if exercisePattern}
        <p class="muted pattern-line">fills {exercisePattern}</p>
      {/if}
    </section>

    <footer class="timer-controls">
      <div class="ctrl-row ctrl-row--nudge">
        <button
          class="ctrl ctrl--secondary"
          type="button"
          onclick={() => dispatch({ type: 'nudge', deltaMs: -15_000 })}
          aria-label="Subtract 15 seconds"
        >
          −15s
        </button>
        <button
          class="ctrl ctrl--secondary"
          type="button"
          onclick={() => dispatch({ type: 'nudge', deltaMs: 15_000 })}
          aria-label="Add 15 seconds"
        >
          +15s
        </button>
      </div>

      <div class="ctrl-row ctrl-row--skip">
        <button
          class="ctrl"
          type="button"
          onclick={() => dispatch({ type: 'skipBack' })}
          aria-label="Skip back"
        >
          <svg viewBox="0 0 24 24" width="28" height="28" aria-hidden="true">
            <path d="M19 5v14L8 12zM6 5h2v14H6z" fill="currentColor" />
          </svg>
        </button>

        <button
          class="ctrl ctrl--primary"
          type="button"
          onclick={() => dispatch({ type: 'togglePause' })}
          aria-label={paused ? 'Resume' : 'Pause'}
        >
          {#if paused}
            <svg viewBox="0 0 24 24" width="40" height="40" aria-hidden="true">
              <path d="M7 5v14l13-7z" fill="currentColor" />
            </svg>
          {:else}
            <svg viewBox="0 0 24 24" width="40" height="40" aria-hidden="true">
              <path d="M7 5h4v14H7zM13 5h4v14h-4z" fill="currentColor" />
            </svg>
          {/if}
        </button>

        <button
          class="ctrl"
          type="button"
          onclick={() => dispatch({ type: 'skipForward' })}
          aria-label="Skip forward"
        >
          <svg viewBox="0 0 24 24" width="28" height="28" aria-hidden="true">
            <path d="M5 5l11 7-11 7zM16 5h2v14h-2z" fill="currentColor" />
          </svg>
        </button>
      </div>

      <button
        class="ctrl ctrl--blocked"
        type="button"
        onclick={() => dispatch({ type: 'blocked' })}
        disabled={!blockedAvailable}
      >
        Blocked?
      </button>
    </footer>
  </div>

  {#if peekOpen && exercise}
    <PeekSheet {exercise} onDismiss={closePeek} />
  {/if}

  {#if actualOpen && exercise && exercise.block === 'strength'}
    <ActualSheet
      {exercise}
      currentWeightKg={getWorkingWeight(exercise.slug, getLastLocation()) ??
        exercise.startingWeightKg ??
        null}
      currentReps={exercise.reps ?? 0}
      onDismiss={closeActual}
    />
  {/if}

  {#if deloadOpen && deloadContext && exerciseBySlug[deloadContext.slug]}
    <DeloadSheet
      exercise={exerciseBySlug[deloadContext.slug]!}
      currentWeightKg={deloadContext.weightKg}
      onDecision={handleDeloadDecision}
    />
  {/if}
{:else}
  <div class="loading" aria-hidden="true"></div>
{/if}

<style>
  .timer {
    --phase: var(--accent-work);
    min-height: calc(100svh - var(--app-pad-top) - var(--app-pad-bottom));
    min-height: calc(100dvh - var(--app-pad-top) - var(--app-pad-bottom));
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
  }
  .timer.phase-work {
    --phase: var(--accent-work);
  }
  .timer.phase-rest {
    --phase: var(--accent-rest);
  }
  .timer.phase-warn {
    --phase: var(--accent-warn);
  }
  .timer.paused {
    --phase: var(--muted);
  }

  .timer-top {
    display: flex;
    justify-content: flex-end;
    min-height: 44px;
  }
  .end-btn {
    color: var(--muted);
    border: 1px solid var(--border);
    background: transparent;
    padding: var(--space-2) var(--space-3);
    border-radius: var(--radius-pill);
    font-size: 0.8rem;
    font-weight: 700;
    letter-spacing: 0.16em;
    text-transform: uppercase;
    transition:
      color 120ms ease,
      border-color 120ms ease,
      background 120ms ease;
  }
  .end-btn:active {
    color: var(--danger);
    border-color: var(--danger);
  }
  .end-btn--confirming {
    color: var(--danger);
    border-color: var(--danger);
    background: rgba(255, 64, 96, 0.12);
  }

  .timer-body {
    flex: 1;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: var(--space-2);
    text-align: center;
    padding: var(--space-1) 0;
  }

  .phase-chip {
    font-size: 0.82rem;
    letter-spacing: 0.36em;
    text-transform: uppercase;
    font-weight: 800;
    color: var(--phase);
    line-height: 1;
    /* Hold horizontal centring without the trailing letter-spacing pulling left. */
    padding-left: 0.36em;
  }

  .exercise-btn {
    background: transparent;
    border: 1px solid var(--border);
    color: inherit;
    padding: var(--space-1) var(--space-2) var(--space-1) var(--space-3);
    border-radius: var(--radius-pill);
    display: inline-flex;
    align-items: center;
    gap: var(--space-2);
    max-width: 100%;
    min-height: 44px;
    transition:
      background 120ms ease,
      border-color 120ms ease;
  }
  .exercise-btn:active {
    background: var(--surface);
    border-color: var(--border-strong);
  }
  .exercise-name {
    font-size: clamp(1.6rem, 7vw, 2.1rem);
    font-weight: 900;
    letter-spacing: -0.025em;
    line-height: 1.05;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    max-width: 100%;
  }
  .peek-icon {
    color: var(--muted);
    display: inline-flex;
    align-items: center;
    flex: 0 0 auto;
  }
  .exercise-btn:active .peek-icon {
    color: var(--fg);
  }

  .set-row {
    display: inline-flex;
    align-items: center;
    gap: var(--space-2);
    padding: var(--space-1) var(--space-2);
    min-height: 32px;
    margin: 0;
  }
  .set-row--btn {
    background: transparent;
    border: none;
    color: inherit;
    font: inherit;
    cursor: pointer;
    border-radius: var(--radius-pill);
    transition: background 120ms ease;
  }
  .set-row--btn:active {
    background: var(--surface);
  }
  .set-row-chev {
    color: var(--dim);
    font-size: 0.85rem;
    line-height: 1;
  }

  .set-dots {
    display: inline-flex;
    align-items: center;
    gap: 10px;
  }
  .set-dot {
    display: inline-block;
    width: 12px;
    height: 12px;
    border-radius: 50%;
    border: 1.5px solid var(--dim);
    background: transparent;
    flex-shrink: 0;
    transition:
      background 120ms ease,
      border-color 120ms ease;
  }
  .set-dot.is-done {
    background: var(--phase);
    border-color: var(--phase);
    opacity: 0.6;
  }
  .set-dot.is-active {
    background: var(--phase);
    border-color: var(--phase);
    outline: 2px solid var(--phase);
    outline-offset: 3px;
  }

  .rep-line {
    font-size: 0.95rem;
    color: var(--muted);
    letter-spacing: 0.04em;
    font-weight: 700;
    display: inline-flex;
    align-items: center;
    gap: var(--space-1);
    margin: 0;
  }
  .meta-sep {
    color: var(--dim);
  }
  .rep-weight,
  .rep-reps {
    color: var(--phase);
    font-weight: 800;
    letter-spacing: -0.005em;
  }

  .up-next {
    display: inline-flex;
    align-items: baseline;
    gap: var(--space-2);
    padding: 6px var(--space-2);
    border: 1px solid var(--border);
    border-radius: var(--radius-pill);
    margin: 0;
    max-width: 100%;
  }
  .up-next-label {
    font-size: 0.65rem;
    letter-spacing: 0.22em;
    text-transform: uppercase;
    color: var(--dim);
    font-weight: 800;
  }
  .up-next-name {
    font-size: 0.95rem;
    color: var(--fg);
    font-weight: 700;
    letter-spacing: -0.01em;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    min-width: 0;
  }

  .countdown {
    font-family: var(--font-display);
    font-size: clamp(7.5rem, 40vw, 13rem);
    font-weight: 900;
    line-height: 0.82;
    letter-spacing: -0.02em;
    color: var(--phase);
    margin-top: 6px;
    font-variant-numeric: tabular-nums;
    transform-origin: center;
    will-change: transform;
  }
  .timer.paused .countdown {
    opacity: 0.55;
  }
  .countdown.is-pulsing {
    animation: countdown-pulse 520ms cubic-bezier(0.2, 0.7, 0.2, 1);
  }
  @keyframes countdown-pulse {
    0% {
      transform: scale(1);
    }
    28% {
      transform: scale(1.12);
    }
    100% {
      transform: scale(1);
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .countdown.is-pulsing {
      animation: none;
    }
  }

  .pattern-line {
    font-size: 0.72rem;
    letter-spacing: 0.18em;
    text-transform: uppercase;
    font-weight: 700;
    margin-top: 2px;
  }

  .timer-controls {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    padding-bottom: env(safe-area-inset-bottom, 0);
  }
  .ctrl-row {
    display: grid;
    gap: var(--space-2);
  }
  .ctrl-row--nudge {
    grid-template-columns: 1fr 1fr;
  }
  .ctrl-row--skip {
    grid-template-columns: 1fr 1.6fr 1fr;
    align-items: stretch;
  }

  .ctrl {
    min-height: var(--tap-min);
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    background: var(--surface);
    color: var(--fg);
    font-family: var(--font-sans);
    font-weight: 800;
    font-size: 1rem;
    letter-spacing: -0.01em;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    transition:
      background 120ms ease,
      transform 80ms ease,
      border-color 120ms ease;
  }
  .ctrl:active {
    transform: scale(0.97);
    background: var(--surface-2);
  }
  .ctrl:disabled {
    opacity: 0.3;
    pointer-events: none;
  }
  .ctrl--secondary {
    font-family: var(--font-mono);
    font-size: 1.05rem;
    letter-spacing: 0.04em;
  }
  .ctrl--primary {
    background: var(--phase);
    color: #0a0a0c;
    border-color: var(--phase);
    min-height: 96px;
  }
  .ctrl--primary:active {
    background: var(--phase);
    filter: brightness(1.1);
  }
  .ctrl--blocked {
    min-height: 60px;
    background: transparent;
    color: var(--accent-warn);
    border-color: var(--border);
    font-size: 0.95rem;
    letter-spacing: 0.06em;
    text-transform: uppercase;
  }
  .ctrl--blocked:active {
    border-color: var(--accent-warn);
    background: rgba(255, 184, 60, 0.08);
  }

  .loading {
    min-height: 60svh;
  }
</style>
