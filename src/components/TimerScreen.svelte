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
  let flashing = $state(false);
  let flashTimeout: ReturnType<typeof setTimeout> | null = null;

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
      promptPhaseText = phaseLabel(machineState);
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
    if (flashTimeout !== null) {
      clearTimeout(flashTimeout);
      flashTimeout = null;
    }
    void releaseWakeLock();
  });

  // ---------------- Display helpers ----------------

  function phaseLabel(s: State): string {
    const phase = s.phase;
    switch (phase.kind) {
      case 'getReady':
        return 'GET READY';
      case 'work': {
        const ex = displayedExercise(s);
        return ex ? `SET ${phase.setNumber}/${ex.sets}` : 'WORK';
      }
      case 'restBetweenSets':
        return 'REST';
      case 'restBetweenExercises':
        return 'REST';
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

  // The dots row is a per-exercise timeline. Each set is encoded as two dots:
  // a leading rest dot then a work dot. So a 3-set exercise renders 6 dots
  // (rest, work, rest, work, rest, work). The "rest" before set 1 corresponds
  // to getReady (first exercise) or restBetweenExercises (subsequent).
  type DotKind = 'rest' | 'work';
  type DotState = 'done' | 'active' | 'upcoming';
  type DotInfo = { kind: DotKind; state: DotState };
  type DotsInfo = {
    dots: DotInfo[];
    setsTotal: number;
  };

  function setDotsInfo(s: State): DotsInfo | null {
    const ex = displayedExercise(s);
    if (!ex) return null;
    const phase = s.phase;
    let activeIndex: number;
    if (phase.kind === 'getReady' || phase.kind === 'restBetweenExercises') {
      activeIndex = 0;
    } else if (phase.kind === 'work') {
      activeIndex = 2 * (phase.setNumber - 1) + 1;
    } else if (phase.kind === 'restBetweenSets') {
      activeIndex = 2 * phase.setNumber;
    } else {
      return null;
    }
    const total = 2 * ex.sets;
    const dots: DotInfo[] = [];
    for (let i = 0; i < total; i++) {
      const kind: DotKind = i % 2 === 0 ? 'rest' : 'work';
      const state: DotState =
        i < activeIndex ? 'done' : i === activeIndex ? 'active' : 'upcoming';
      dots.push({ kind, state });
    }
    return { dots, setsTotal: ex.sets };
  }

  function setDotsLabel(info: DotsInfo, s: State): string {
    const { phase } = s;
    if (phase.kind === 'work') {
      return `Set ${phase.setNumber} of ${info.setsTotal} in progress`;
    }
    if (phase.kind === 'restBetweenSets') {
      return `Resting before set ${phase.setNumber + 1} of ${info.setsTotal}`;
    }
    if (phase.kind === 'restBetweenExercises') {
      return `Resting before next exercise (${info.setsTotal} sets)`;
    }
    if (phase.kind === 'getReady') {
      return `Get ready — ${info.setsTotal} sets`;
    }
    return '';
  }

  function nextExerciseName(s: State): string | null {
    const { phase, queue } = s;
    // Only surface during the final work set of an exercise — a peek that
    // we're about to transition. Hidden during between-set rests and during
    // the rest leading into the next exercise (that screen IS the preview).
    if (phase.kind !== 'work') return null;
    const ex = exerciseBySlug[queue[phase.queueIndex]!.slug];
    if (!ex || phase.setNumber !== ex.sets) return null;
    const next = queue[phase.queueIndex + 1];
    if (!next) return null;
    return exerciseBySlug[next.slug]?.name ?? null;
  }

  function repsText(s: State): string | null {
    const ex = displayedExercise(s);
    if (!ex) return null;
    if (
      s.phase.kind !== 'getReady' &&
      s.phase.kind !== 'work' &&
      s.phase.kind !== 'restBetweenSets' &&
      s.phase.kind !== 'restBetweenExercises'
    ) {
      return null;
    }
    if (ex.block === 'strength' && ex.reps !== undefined) {
      return `${ex.reps} reps`;
    }
    return 'hold';
  }

  function weightText(s: State): string | null {
    const ex = displayedExercise(s);
    if (!ex || ex.block !== 'strength') return null;
    if (
      s.phase.kind !== 'getReady' &&
      s.phase.kind !== 'work' &&
      s.phase.kind !== 'restBetweenSets' &&
      s.phase.kind !== 'restBetweenExercises'
    ) {
      return null;
    }
    const location = getLastLocation();
    const kg = getWorkingWeight(ex.slug, location) ?? ex.startingWeightKg;
    if (kg == null) return null;
    return `${kg} kg`;
  }

  function sessionProgressInfo(
    s: State,
  ): { total: number; currentIndex: number; allDone: boolean } | null {
    const total = s.queue.length;
    if (total === 0) return null;
    const { phase } = s;
    if (phase.kind === 'getReady') {
      return { total, currentIndex: 0, allDone: false };
    }
    if (
      phase.kind === 'work' ||
      phase.kind === 'restBetweenSets' ||
      phase.kind === 'restBetweenExercises'
    ) {
      return { total, currentIndex: phase.queueIndex, allDone: false };
    }
    return { total, currentIndex: total, allDone: true };
  }

  function rightSkipLabel(s: State): string {
    switch (s.phase.kind) {
      case 'work':
        return 'End set';
      case 'restBetweenSets':
      case 'restBetweenExercises':
        return 'Skip rest';
      case 'getReady':
        return 'Start now';
      case 'done':
        return 'Skip';
    }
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
  const phaseText = $derived(
    machineState ? phaseLabel(machineState) : '',
  );
  const phaseClass = $derived(
    machineState ? phaseAccent(machineState.phase) : '',
  );
  const sessionProgress = $derived(
    machineState ? sessionProgressInfo(machineState) : null,
  );
  const rightSkipText = $derived(
    machineState ? rightSkipLabel(machineState) : 'Skip',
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
      flashPhase();
      return;
    }
    if (prev.phase.kind === 'work') {
      cueWorkEnd();
      hapticTransition();
      flashPhase();
      return;
    }
    hapticTransition();
  }

  function flashPhase() {
    // Clear any in-flight flash first so a rapid second transition restarts
    // the animation cleanly.
    flashing = false;
    if (flashTimeout !== null) {
      clearTimeout(flashTimeout);
      flashTimeout = null;
    }
    // Defer one frame so Svelte flushes the new phaseClass before the
    // `.is-flashing` class is applied — otherwise the flash paints with the
    // outgoing phase's color.
    requestAnimationFrame(() => {
      flashing = true;
      flashTimeout = setTimeout(() => {
        flashing = false;
        flashTimeout = null;
      }, 260);
    });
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
    const phase = phaseLabel(s);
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

  // iOS Safari silently rejects navigator.wakeLock.request() when there's no
  // recent user activation — and the activation from the previous page's
  // "Let's go" tap doesn't survive the page navigation that brought us here.
  // Retrying on every pointerdown picks the lock up on the user's next tap;
  // acquireWakeLock is idempotent so this is cheap.
  function handleUserGesture() {
    void acquireWakeLock();
  }

  function attachListeners() {
    if (listenersAttached) return;
    listenersAttached = true;
    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('pagehide', handlePageHide);
    window.addEventListener('pageshow', handlePageShow);
    window.addEventListener('beforeunload', handleBeforeUnload);
    window.addEventListener('pointerdown', handleUserGesture);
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
      window.removeEventListener('pointerdown', handleUserGesture);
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
  <div
    class="phase-flash {phaseClass}"
    class:is-flashing={flashing}
    aria-hidden="true"
  ></div>
  <div class="timer {phaseClass}" class:paused>
    {#if sessionProgress}
      <ol
        class="session-progress"
        aria-label="Exercise {Math.min(
          sessionProgress.currentIndex + 1,
          sessionProgress.total,
        )} of {sessionProgress.total}"
      >
        {#each Array(sessionProgress.total) as _, i}
          <li
            class="session-progress-segment"
            class:is-done={sessionProgress.allDone ||
              i < sessionProgress.currentIndex}
            class:is-current={!sessionProgress.allDone &&
              i === sessionProgress.currentIndex}
          ></li>
        {/each}
      </ol>
    {/if}

    <section class="timer-body">
      <div class="timer-info">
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

        {#if weight || reps}
          {#if specTappable}
            <button
              class="rep-row rep-row--btn"
              type="button"
              onclick={openActual}
              aria-label="Edit set"
            >
              {#if weight}
                <span class="rep-weight">{weight}</span>
              {/if}
              {#if weight && reps}
                <span class="meta-sep">·</span>
              {/if}
              {#if reps}
                <span class="rep-reps">{reps}</span>
              {/if}
              <span class="rep-row-edit" aria-hidden="true">
                <svg viewBox="0 0 24 24" width="16" height="16">
                  <path
                    d="M3 17.25V21h3.75L17.81 9.94l-3.75-3.75L3 17.25zM20.71 7.04a.996.996 0 0 0 0-1.41l-2.34-2.34a.996.996 0 0 0-1.41 0l-1.83 1.83 3.75 3.75 1.83-1.83z"
                    fill="currentColor"
                  />
                </svg>
              </span>
            </button>
          {:else}
            <p class="rep-row">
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
        {/if}
      </div>

      <div class="timer-clock">
        {#if dots}
          <p class="set-row" aria-label={dotsLabel}>
            <span class="set-dots" aria-hidden="true">
              {#each dots.dots as dot}
                <span
                  class="set-dot"
                  class:kind-rest={dot.kind === 'rest'}
                  class:kind-work={dot.kind === 'work'}
                  class:is-done={dot.state === 'done'}
                  class:is-active={dot.state === 'active'}
                ></span>
              {/each}
            </span>
          </p>
        {/if}

        <p class="phase-chip">{phaseText}</p>

        <p class="countdown" aria-live="polite" bind:this={countdownEl}>
          {timeText}
        </p>
        <p
          class="up-next"
          class:is-hidden={!upNextName}
          aria-label={upNextName ? `Up next: ${upNextName}` : undefined}
          aria-hidden={!upNextName}
        >
          <span class="up-next-arrow" aria-hidden="true">↪</span>
          <span class="up-next-name">{upNextName ?? ''}</span>
        </p>
      </div>
    </section>

    <footer class="timer-controls">
      <div class="ctrl-row ctrl-row--nudge">
        <button
          class="ctrl ctrl--nudge-btn"
          type="button"
          onclick={() => dispatch({ type: 'nudge', deltaMs: 15_000 })}
          aria-label="Add 15 seconds"
        >
          <svg
            viewBox="0 0 24 24"
            width="34"
            height="34"
            aria-hidden="true"
            class="nudge-icon"
          >
            <path
              d="M11.99 5V1L7 6l4.99 5V7c3.31 0 6 2.69 6 6s-2.69 6-6 6-6-2.69-6-6H4c0 4.42 3.58 8 8 8s8-3.58 8-8-3.58-8-8-8z"
              fill="currentColor"
            />
            <text
              x="12"
              y="17"
              font-size="9"
              font-weight="900"
              fill="currentColor"
              text-anchor="middle">15</text
            >
          </svg>
        </button>
        <button
          class="ctrl ctrl--nudge-btn"
          type="button"
          onclick={() => dispatch({ type: 'nudge', deltaMs: -15_000 })}
          aria-label="Subtract 15 seconds"
        >
          <svg
            viewBox="0 0 24 24"
            width="34"
            height="34"
            aria-hidden="true"
            class="nudge-icon"
          >
            <path
              d="M12.01 5V1l5 5-5 5V7c-3.31 0-6 2.69-6 6s2.69 6 6 6 6-2.69 6-6h2c0 4.42-3.58 8-8 8s-8-3.58-8-8 3.58-8 8-8z"
              fill="currentColor"
            />
            <text
              x="12"
              y="17"
              font-size="9"
              font-weight="900"
              fill="currentColor"
              text-anchor="middle">15</text
            >
          </svg>
        </button>
      </div>

      <div class="ctrl-row ctrl-row--skip">
        <button
          class="ctrl ctrl--skip-text"
          type="button"
          onclick={() => dispatch({ type: 'skipBack' })}
          aria-label="Go back"
        >
          ← Back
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
          class="ctrl ctrl--skip-text"
          type="button"
          onclick={() => dispatch({ type: 'skipForward' })}
          aria-label={rightSkipText}
        >
          {rightSkipText} →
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

  <div class="end-zone">
    <button
      class="end-btn"
      class:end-btn--confirming={endConfirming}
      type="button"
      onclick={handleEndClick}
    >
      {endConfirming ? 'Tap to confirm ending session' : 'End session'}
    </button>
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

  .session-progress {
    display: flex;
    gap: 4px;
    margin: 0;
    padding: 0;
    list-style: none;
    height: 3px;
  }
  .session-progress-segment {
    flex: 1;
    height: 100%;
    border-radius: 2px;
    background: transparent;
    border: 1px solid var(--border);
    transition:
      background 160ms ease,
      border-color 160ms ease,
      opacity 160ms ease;
  }
  .session-progress-segment.is-done {
    background: var(--muted);
    border-color: var(--muted);
    opacity: 0.5;
  }
  .session-progress-segment.is-current {
    background: var(--fg);
    border-color: var(--fg);
  }

  .end-zone {
    /* Just below the Blocked button — a small scroll reveals it, but it's
       not in the main reach zone so it can't be fat-fingered mid-workout. */
    margin-top: var(--space-4);
    padding-bottom: env(safe-area-inset-bottom, 0);
    display: flex;
    justify-content: center;
  }
  .end-btn {
    color: var(--dim);
    background: transparent;
    border: none;
    padding: var(--space-2) var(--space-3);
    font-size: 0.85rem;
    font-weight: 600;
    letter-spacing: 0.04em;
    min-height: 44px;
    transition: color 120ms ease;
  }
  .end-btn:active {
    color: var(--danger);
  }
  .end-btn--confirming {
    color: var(--danger);
    font-weight: 700;
  }

  .timer-body {
    flex: 1;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--space-3);
    text-align: center;
    padding: var(--space-1) 0;
  }
  .timer-info {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--space-2);
    max-width: 100%;
    padding-top: var(--space-2);
  }
  .timer-clock {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--space-2);
    margin-top: auto;
    margin-bottom: var(--space-2);
  }
  .timer-clock .set-row {
    margin-bottom: var(--space-3);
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
    border: none;
    color: inherit;
    padding: var(--space-1) var(--space-2);
    border-radius: var(--radius-md);
    display: inline-flex;
    align-items: center;
    gap: var(--space-2);
    max-width: 100%;
    min-height: 44px;
    transition: background 120ms ease;
  }
  .exercise-btn:active {
    background: var(--surface);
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
    text-decoration: underline dotted var(--border-strong);
    text-decoration-thickness: 2px;
    text-underline-offset: 0.2em;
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
    justify-content: center;
    min-height: 24px;
    margin: 0;
  }
  .set-dots {
    display: inline-flex;
    align-items: center;
    gap: 6px;
  }
  .set-dot {
    display: inline-block;
    flex-shrink: 0;
    opacity: 0.45;
    transition:
      background 120ms ease,
      border-color 120ms ease,
      opacity 120ms ease,
      transform 120ms ease;
  }
  .set-dot.kind-work {
    width: 14px;
    height: 14px;
    border-radius: 50%;
    border: 1.5px solid var(--accent-work);
    background: transparent;
  }
  .set-dot.kind-work.is-done,
  .set-dot.kind-work.is-active {
    background: var(--accent-work);
  }
  .set-dot.kind-rest {
    width: 18px;
    height: 2px;
    border-radius: 1px;
    background: var(--accent-rest);
  }
  .set-dot.is-done {
    opacity: 0.3;
  }
  .set-dot.kind-work.is-active {
    opacity: 1;
    outline: 2px solid var(--phase);
    outline-offset: 3px;
  }
  .set-dot.kind-rest.is-active {
    opacity: 1;
    transform: scaleY(2);
  }
  .timer.paused .set-dot {
    opacity: 0.3;
  }

  .rep-row {
    font-size: clamp(1.15rem, 4.2vw, 1.4rem);
    color: var(--muted);
    letter-spacing: 0;
    font-weight: 700;
    display: inline-flex;
    align-items: center;
    gap: var(--space-2);
    margin: 0;
    padding: 4px var(--space-2);
    min-height: 36px;
    border-radius: var(--radius-pill);
  }
  .rep-row--btn {
    background: transparent;
    border: none;
    color: inherit;
    font: inherit;
    cursor: pointer;
    transition: background 120ms ease;
  }
  .rep-row--btn:active {
    background: var(--surface);
  }
  .rep-row-edit {
    color: var(--muted);
    display: inline-flex;
    align-items: center;
    margin-left: 4px;
  }
  .meta-sep {
    color: var(--dim);
  }
  .rep-weight,
  .rep-reps {
    color: var(--fg);
    font-weight: 800;
    letter-spacing: -0.005em;
  }

  .up-next {
    display: inline-flex;
    align-items: baseline;
    gap: 8px;
    margin: 0;
    max-width: 100%;
    color: var(--muted);
    font-size: 0.95rem;
    font-weight: 600;
    min-height: 1.5em;
  }
  .up-next.is-hidden {
    visibility: hidden;
  }
  .up-next-arrow {
    color: var(--dim);
    font-size: 1.05rem;
    line-height: 1;
  }
  .up-next-name {
    color: var(--fg);
    font-weight: 700;
    letter-spacing: -0.005em;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    min-width: 0;
  }

  .countdown {
    font-family: var(--font-mono);
    font-size: clamp(6.5rem, 34vw, 11rem);
    font-weight: 800;
    line-height: 0.9;
    letter-spacing: -0.04em;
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
  @keyframes countdown-pulse-fade {
    0% {
      opacity: 1;
    }
    28% {
      opacity: 0.5;
    }
    100% {
      opacity: 1;
    }
  }

  .phase-flash {
    position: fixed;
    inset: 0;
    background: var(--phase);
    pointer-events: none;
    opacity: 0;
    z-index: 100;
  }
  .phase-flash.is-flashing {
    animation: phase-flash 220ms ease-out;
  }
  @keyframes phase-flash {
    0% {
      opacity: 0;
    }
    35% {
      opacity: 0.32;
    }
    100% {
      opacity: 0;
    }
  }
  @keyframes phase-flash-soft {
    0% {
      opacity: 0;
    }
    50% {
      opacity: 0.18;
    }
    100% {
      opacity: 0;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .countdown.is-pulsing {
      animation: countdown-pulse-fade 520ms cubic-bezier(0.2, 0.7, 0.2, 1);
    }
    .phase-flash.is-flashing {
      animation: phase-flash-soft 300ms ease-out;
    }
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
  .ctrl--nudge-btn {
    color: var(--muted);
    background: transparent;
  }
  .ctrl--nudge-btn:active {
    color: var(--fg);
    background: var(--surface);
  }
  .nudge-icon {
    display: block;
  }
  .ctrl--skip-text {
    font-size: 0.95rem;
    font-weight: 700;
    letter-spacing: 0.01em;
    color: var(--muted);
  }
  .ctrl--skip-text:active {
    color: var(--fg);
  }
  .ctrl--primary {
    background: var(--accent);
    color: #0a0a0c;
    border-color: var(--accent);
    min-height: 96px;
  }
  .ctrl--primary:active {
    background: var(--accent);
    filter: brightness(0.92);
  }
  .ctrl--blocked {
    min-height: var(--tap-min);
    background: transparent;
    color: var(--fg);
    border-color: var(--border);
    font-size: 1.125rem;
    font-weight: 700;
    letter-spacing: -0.01em;
  }

  .loading {
    min-height: 60svh;
  }
</style>
