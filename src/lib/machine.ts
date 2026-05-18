import { exerciseBySlug, session } from '@/data/session';

// Phase convention: restBetweenExercises(index) is the rest leading INTO
// queue[index]. (Picked so Blocked composes cleanly: after splicing+inserting
// at currentIndex+1, the next-to-play is queue[currentIndex], which
// restBetweenExercises(currentIndex) hands to.)
export type Phase =
  | { kind: 'getReady' }
  | { kind: 'work'; queueIndex: number; setNumber: number }
  | { kind: 'restBetweenSets'; queueIndex: number; setNumber: number }
  | { kind: 'restBetweenExercises'; queueIndex: number }
  | { kind: 'done' };

export type QueueSlug = { slug: string };

export type State = {
  sessionStartedAt: number;
  phase: Phase;
  phaseStartedAt: number;
  phaseDurationMs: number;
  pausedAt: number | null;
  hiddenAt: number | null;
  queue: QueueSlug[];
  completed: string[];
  removedSlugs: string[];
};

export type Action =
  | { type: 'tick' }
  | { type: 'togglePause' }
  | { type: 'skipForward' }
  | { type: 'skipBack' }
  | { type: 'nudge'; deltaMs: number }
  | { type: 'blocked' }
  | { type: 'visibilityChange'; hidden: boolean }
  | { type: 'endSession' };

export type PersistableAction = Exclude<Action, { type: 'tick' }>;

export function initialState(
  queue: QueueSlug[],
  removedSlugs: string[],
  sessionStartedAt: number,
): State {
  return {
    sessionStartedAt,
    phase: { kind: 'getReady' },
    phaseStartedAt: sessionStartedAt,
    phaseDurationMs: session.getReadySeconds * 1000,
    pausedAt: null,
    hiddenAt: null,
    queue,
    completed: [],
    removedSlugs,
  };
}

export function msLeft(state: State, nowMs: number): number {
  const anchor = state.pausedAt ?? state.hiddenAt ?? nowMs;
  return state.phaseDurationMs - (anchor - state.phaseStartedAt);
}

export function isPaused(state: State): boolean {
  return state.pausedAt !== null;
}

export function currentSlug(state: State): string | null {
  const { phase, queue } = state;
  if (
    phase.kind === 'work' ||
    phase.kind === 'restBetweenSets' ||
    phase.kind === 'restBetweenExercises'
  ) {
    return queue[phase.queueIndex]?.slug ?? null;
  }
  return null;
}

type Transition = { phase: Phase; durationMs: number; completedSlug?: string };

function nextPhase(state: State): Transition | null {
  const { phase, queue } = state;
  switch (phase.kind) {
    case 'getReady': {
      if (queue.length === 0) return { phase: { kind: 'done' }, durationMs: 0 };
      const firstExercise = exerciseBySlug[queue[0]!.slug];
      if (!firstExercise) return { phase: { kind: 'done' }, durationMs: 0 };
      return {
        phase: { kind: 'work', queueIndex: 0, setNumber: 1 },
        durationMs: firstExercise.workSeconds * 1000,
      };
    }
    case 'work': {
      const currentExercise = exerciseBySlug[queue[phase.queueIndex]!.slug]!;
      if (phase.setNumber < currentExercise.sets) {
        return {
          phase: {
            kind: 'restBetweenSets',
            queueIndex: phase.queueIndex,
            setNumber: phase.setNumber,
          },
          durationMs: currentExercise.restSeconds * 1000,
        };
      }
      const completedSlug = currentExercise.slug;
      const nextExerciseIndex = phase.queueIndex + 1;
      if (nextExerciseIndex >= queue.length) {
        return { phase: { kind: 'done' }, durationMs: 0, completedSlug };
      }
      const upcomingExercise = exerciseBySlug[queue[nextExerciseIndex]!.slug]!;
      const restDurationMs =
        session.restBetweenExercisesSeconds[upcomingExercise.block] * 1000;
      return {
        phase: { kind: 'restBetweenExercises', queueIndex: nextExerciseIndex },
        durationMs: restDurationMs,
        completedSlug,
      };
    }
    case 'restBetweenSets': {
      const currentExercise = exerciseBySlug[queue[phase.queueIndex]!.slug]!;
      return {
        phase: {
          kind: 'work',
          queueIndex: phase.queueIndex,
          setNumber: phase.setNumber + 1,
        },
        durationMs: currentExercise.workSeconds * 1000,
      };
    }
    case 'restBetweenExercises': {
      const upcomingExercise = exerciseBySlug[queue[phase.queueIndex]!.slug]!;
      return {
        phase: { kind: 'work', queueIndex: phase.queueIndex, setNumber: 1 },
        durationMs: upcomingExercise.workSeconds * 1000,
      };
    }
    case 'done':
      return null;
  }
}

function enterPhase(
  state: State,
  phase: Phase,
  durationMs: number,
  nowMs: number,
): State {
  return {
    ...state,
    phase,
    phaseStartedAt: state.pausedAt ?? nowMs,
    phaseDurationMs: durationMs,
    hiddenAt: null,
  };
}

function advance(state: State, nowMs: number): State {
  const transition = nextPhase(state);
  if (!transition) return state;
  const completed =
    transition.completedSlug &&
    !state.completed.includes(transition.completedSlug)
      ? [...state.completed, transition.completedSlug]
      : state.completed;
  return {
    ...state,
    phase: transition.phase,
    phaseStartedAt: state.pausedAt ?? nowMs,
    phaseDurationMs: transition.durationMs,
    hiddenAt: null,
    completed,
  };
}

export function reduce(state: State, action: Action, nowMs: number): State {
  if (state.phase.kind === 'done') return state;

  switch (action.type) {
    case 'tick': {
      if (state.pausedAt !== null) return state;
      if (state.phase.kind === 'work' && state.hiddenAt !== null) return state;
      if (msLeft(state, nowMs) <= 0) {
        // Anchor the new phase at the natural transition moment, not nowMs.
        // Replay relies on this — looping ticks at a future nowMs catches up
        // through every phase that should have elapsed by then.
        const naturalMoment = state.phaseStartedAt + state.phaseDurationMs;
        return advance(state, naturalMoment);
      }
      return state;
    }

    case 'togglePause': {
      if (state.pausedAt !== null) {
        const pausedDurationMs = nowMs - state.pausedAt;
        return {
          ...state,
          pausedAt: null,
          phaseStartedAt: state.phaseStartedAt + pausedDurationMs,
        };
      }
      return { ...state, pausedAt: nowMs };
    }

    case 'skipForward': {
      return advance(state, nowMs);
    }

    case 'skipBack': {
      const phase = state.phase;
      if (phase.kind === 'getReady') {
        return enterPhase(state, phase, session.getReadySeconds * 1000, nowMs);
      }
      if (phase.kind === 'work') {
        const currentExercise =
          exerciseBySlug[state.queue[phase.queueIndex]!.slug]!;
        if (phase.setNumber > 1) {
          return enterPhase(
            state,
            {
              kind: 'restBetweenSets',
              queueIndex: phase.queueIndex,
              setNumber: phase.setNumber - 1,
            },
            currentExercise.restSeconds * 1000,
            nowMs,
          );
        }
        // First set of exercise: cross the boundary backwards.
        if (phase.queueIndex > 0) {
          return enterPhase(
            state,
            { kind: 'restBetweenExercises', queueIndex: phase.queueIndex },
            session.restBetweenExercisesSeconds[currentExercise.block] * 1000,
            nowMs,
          );
        }
        // First exercise's first set: fall back to getReady.
        return enterPhase(
          state,
          { kind: 'getReady' },
          session.getReadySeconds * 1000,
          nowMs,
        );
      }
      if (phase.kind === 'restBetweenSets') {
        const currentExercise =
          exerciseBySlug[state.queue[phase.queueIndex]!.slug]!;
        return enterPhase(
          state,
          {
            kind: 'work',
            queueIndex: phase.queueIndex,
            setNumber: phase.setNumber,
          },
          currentExercise.workSeconds * 1000,
          nowMs,
        );
      }
      if (phase.kind === 'restBetweenExercises') {
        const prevIndex = phase.queueIndex - 1;
        if (prevIndex >= 0) {
          const prevExercise =
            exerciseBySlug[state.queue[prevIndex]!.slug]!;
          return enterPhase(
            state,
            {
              kind: 'work',
              queueIndex: prevIndex,
              setNumber: prevExercise.sets,
            },
            prevExercise.workSeconds * 1000,
            nowMs,
          );
        }
        // Edge case (Blocked on the very first exercise): no prior exercise.
        return enterPhase(
          state,
          { kind: 'getReady' },
          session.getReadySeconds * 1000,
          nowMs,
        );
      }
      return state;
    }

    case 'nudge': {
      const newDurationMs = Math.max(0, state.phaseDurationMs + action.deltaMs);
      const nudged = { ...state, phaseDurationMs: newDurationMs };
      if (msLeft(nudged, nowMs) <= 0) return advance(nudged, nowMs);
      return nudged;
    }

    case 'blocked': {
      const phase = state.phase;
      if (phase.kind !== 'work' && phase.kind !== 'restBetweenSets')
        return state;
      const currentIndex = phase.queueIndex;
      if (currentIndex >= state.queue.length - 1) return state;
      const mutatedQueue = state.queue.slice();
      const [movedEntry] = mutatedQueue.splice(currentIndex, 1);
      mutatedQueue.splice(currentIndex + 1, 0, movedEntry!);
      return {
        ...state,
        queue: mutatedQueue,
        phase: { kind: 'restBetweenExercises', queueIndex: currentIndex },
        phaseStartedAt: state.pausedAt ?? nowMs,
        phaseDurationMs: session.restBetweenExercisesSeconds.strength * 1000,
        hiddenAt: null,
      };
    }

    case 'visibilityChange': {
      if (action.hidden) {
        if (
          state.phase.kind === 'work' &&
          state.pausedAt === null &&
          state.hiddenAt === null
        ) {
          return { ...state, hiddenAt: nowMs };
        }
        return state;
      }
      if (state.hiddenAt !== null) {
        if (state.pausedAt === null) {
          const hiddenDurationMs = nowMs - state.hiddenAt;
          return {
            ...state,
            hiddenAt: null,
            phaseStartedAt: state.phaseStartedAt + hiddenDurationMs,
          };
        }
        return { ...state, hiddenAt: null };
      }
      return state;
    }

    case 'endSession': {
      return {
        ...state,
        phase: { kind: 'done' },
        phaseStartedAt: nowMs,
        phaseDurationMs: 0,
        pausedAt: null,
        hiddenAt: null,
      };
    }
  }
}
