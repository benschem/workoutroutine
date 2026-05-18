import { describe, expect, it } from 'vitest';
import { exerciseBySlug, session } from '@/data/session';
import {
  initialState,
  msLeft,
  reduce,
  type QueueSlug,
  type State,
} from '@/lib/machine';

const SESSION_START_MS = 1_000_000;
const GET_READY_MS = session.getReadySeconds * 1000;

function queueOf(...slugs: string[]): QueueSlug[] {
  return slugs.map((slug) => ({ slug }));
}

const GOBLET_SQUAT = 'goblet-squat';
const ROMANIAN_DEADLIFT = 'romanian-deadlift';
const BENCH_PRESS = 'dumbbell-bench-press';
const DEEP_SQUAT_HOLD = 'deep-squat-hold';

const STRENGTH_WORK_MS = exerciseBySlug[GOBLET_SQUAT]!.workSeconds * 1000;
const STRENGTH_REST_MS = exerciseBySlug[GOBLET_SQUAT]!.restSeconds * 1000;
const STRENGTH_BETWEEN_MS = session.restBetweenExercisesSeconds.strength * 1000;

function endOfPhase(state: State): number {
  return state.phaseStartedAt + state.phaseDurationMs;
}

describe('reducer — basic transitions', () => {
  it('getReady → work(0,1) on tick after countdown', () => {
    const initial = initialState(queueOf(GOBLET_SQUAT), [], SESSION_START_MS);
    expect(initial.phase).toEqual({ kind: 'getReady' });
    expect(initial.phaseDurationMs).toBe(GET_READY_MS);

    const afterTick = reduce(
      initial,
      { type: 'tick' },
      endOfPhase(initial) + 1,
    );
    expect(afterTick.phase).toEqual({
      kind: 'work',
      queueIndex: 0,
      setNumber: 1,
    });
    expect(afterTick.phaseDurationMs).toBe(STRENGTH_WORK_MS);
  });

  it('work → restBetweenSets → work cycle', () => {
    let state = initialState(queueOf(GOBLET_SQUAT), [], SESSION_START_MS);
    state = reduce(state, { type: 'tick' }, endOfPhase(state) + 1); // → work(0,1)
    state = reduce(state, { type: 'tick' }, endOfPhase(state) + 1); // → restBetweenSets(0,1)
    expect(state.phase).toEqual({
      kind: 'restBetweenSets',
      queueIndex: 0,
      setNumber: 1,
    });
    expect(state.phaseDurationMs).toBe(STRENGTH_REST_MS);
    state = reduce(state, { type: 'tick' }, endOfPhase(state) + 1); // → work(0,2)
    expect(state.phase).toEqual({ kind: 'work', queueIndex: 0, setNumber: 2 });
  });

  it('last set of last exercise → done', () => {
    let state = initialState(queueOf(GOBLET_SQUAT), [], SESSION_START_MS);
    // getReady → work(0,1) → rest(0,1) → work(0,2) → rest(0,2) → work(0,3) → done
    for (let step = 0; step < 6; step++) {
      state = reduce(state, { type: 'tick' }, endOfPhase(state) + 1);
    }
    expect(state.phase).toEqual({ kind: 'done' });
    expect(state.completed).toEqual([GOBLET_SQUAT]);
  });

  it('multi-exercise: last set → restBetweenExercises → work(next, 1)', () => {
    let state = initialState(
      queueOf(GOBLET_SQUAT, ROMANIAN_DEADLIFT),
      [],
      SESSION_START_MS,
    );
    for (let step = 0; step < 6; step++) {
      state = reduce(state, { type: 'tick' }, endOfPhase(state) + 1);
    }
    expect(state.phase).toEqual({
      kind: 'restBetweenExercises',
      queueIndex: 1,
    });
    expect(state.phaseDurationMs).toBe(STRENGTH_BETWEEN_MS);
    expect(state.completed).toEqual([GOBLET_SQUAT]);

    state = reduce(state, { type: 'tick' }, endOfPhase(state) + 1);
    expect(state.phase).toEqual({ kind: 'work', queueIndex: 1, setNumber: 1 });
  });

  it('uses upcoming exercise block for inter-exercise rest', () => {
    let state = initialState(
      queueOf(GOBLET_SQUAT, DEEP_SQUAT_HOLD),
      [],
      SESSION_START_MS,
    );
    for (let step = 0; step < 6; step++) {
      state = reduce(state, { type: 'tick' }, endOfPhase(state) + 1);
    }
    expect(state.phase).toEqual({
      kind: 'restBetweenExercises',
      queueIndex: 1,
    });
    expect(state.phaseDurationMs).toBe(
      session.restBetweenExercisesSeconds.mobility * 1000,
    );
  });

  it('empty queue: getReady → done', () => {
    const initial = initialState([], [], SESSION_START_MS);
    const afterTick = reduce(
      initial,
      { type: 'tick' },
      endOfPhase(initial) + 1,
    );
    expect(afterTick.phase).toEqual({ kind: 'done' });
  });
});

describe('reducer — Blocked', () => {
  it('moves current to N+1 and runs the next one before returning, blocked restarts at set 1', () => {
    let state = initialState(
      queueOf(GOBLET_SQUAT, ROMANIAN_DEADLIFT, BENCH_PRESS),
      [],
      SESSION_START_MS,
    );
    state = reduce(state, { type: 'tick' }, endOfPhase(state) + 1); // → work(0,1)
    expect(state.phase).toEqual({ kind: 'work', queueIndex: 0, setNumber: 1 });

    const blockedAt = SESSION_START_MS + GET_READY_MS + 5_000;
    state = reduce(state, { type: 'blocked' }, blockedAt);
    expect(state.queue.map((entry) => entry.slug)).toEqual([
      ROMANIAN_DEADLIFT,
      GOBLET_SQUAT,
      BENCH_PRESS,
    ]);
    expect(state.phase).toEqual({
      kind: 'restBetweenExercises',
      queueIndex: 0,
    });
    expect(state.phaseDurationMs).toBe(STRENGTH_BETWEEN_MS);

    // → work(0,1) = Romanian deadlift, set 1
    state = reduce(state, { type: 'tick' }, endOfPhase(state) + 1);
    expect(state.phase).toEqual({ kind: 'work', queueIndex: 0, setNumber: 1 });
    expect(state.queue[0]!.slug).toBe(ROMANIAN_DEADLIFT);

    // Burn through RDL: rest(0,1) → work(0,2) → rest(0,2) → work(0,3) → restBetweenExercises(1)
    for (let step = 0; step < 5; step++) {
      state = reduce(state, { type: 'tick' }, endOfPhase(state) + 1);
    }
    expect(state.phase).toEqual({
      kind: 'restBetweenExercises',
      queueIndex: 1,
    });

    // → work(1,1) = blocked GOBLET_SQUAT, restarted at set 1
    state = reduce(state, { type: 'tick' }, endOfPhase(state) + 1);
    expect(state.phase).toEqual({ kind: 'work', queueIndex: 1, setNumber: 1 });
    expect(state.queue[1]!.slug).toBe(GOBLET_SQUAT);
  });

  it('is a no-op when current is the last exercise', () => {
    let state = initialState(
      queueOf(GOBLET_SQUAT, ROMANIAN_DEADLIFT),
      [],
      SESSION_START_MS,
    );
    for (let step = 0; step < 7; step++) {
      state = reduce(state, { type: 'tick' }, endOfPhase(state) + 1);
    }
    expect(state.phase).toEqual({ kind: 'work', queueIndex: 1, setNumber: 1 });
    const before = state;
    state = reduce(state, { type: 'blocked' }, SESSION_START_MS + 1_000_000);
    expect(state).toBe(before);
  });

  it('is also valid during restBetweenSets', () => {
    let state = initialState(
      queueOf(GOBLET_SQUAT, ROMANIAN_DEADLIFT),
      [],
      SESSION_START_MS,
    );
    state = reduce(state, { type: 'tick' }, endOfPhase(state) + 1); // work(0,1)
    state = reduce(state, { type: 'tick' }, endOfPhase(state) + 1); // restBetweenSets(0,1)
    expect(state.phase.kind).toBe('restBetweenSets');
    state = reduce(state, { type: 'blocked' }, SESSION_START_MS + 100_000);
    expect(state.queue.map((entry) => entry.slug)).toEqual([
      ROMANIAN_DEADLIFT,
      GOBLET_SQUAT,
    ]);
    expect(state.phase).toEqual({
      kind: 'restBetweenExercises',
      queueIndex: 0,
    });
  });
});

describe('reducer — skipBack traverses backwards through the session', () => {
  it('work(i, setNumber>1) → restBetweenSets(i, setNumber-1) full', () => {
    let state = initialState(queueOf(GOBLET_SQUAT), [], SESSION_START_MS);
    state = reduce(state, { type: 'tick' }, endOfPhase(state) + 1); // work(0,1)
    state = reduce(state, { type: 'tick' }, endOfPhase(state) + 1); // rest(0,1)
    state = reduce(state, { type: 'tick' }, endOfPhase(state) + 1); // work(0,2)
    expect(state.phase).toEqual({ kind: 'work', queueIndex: 0, setNumber: 2 });

    state = reduce(state, { type: 'skipBack' }, SESSION_START_MS + 9_999_999);
    expect(state.phase).toEqual({
      kind: 'restBetweenSets',
      queueIndex: 0,
      setNumber: 1,
    });
    expect(state.phaseDurationMs).toBe(STRENGTH_REST_MS);
    expect(msLeft(state, state.phaseStartedAt)).toBe(STRENGTH_REST_MS);
  });

  it('work(0, 1) → getReady (first exercise has no prior phase)', () => {
    let state = initialState(queueOf(GOBLET_SQUAT), [], SESSION_START_MS);
    state = reduce(state, { type: 'tick' }, endOfPhase(state) + 1); // work(0,1)
    const skipBackAt = SESSION_START_MS + GET_READY_MS + 10_000;
    state = reduce(state, { type: 'skipBack' }, skipBackAt);
    expect(state.phase).toEqual({ kind: 'getReady' });
    expect(state.phaseDurationMs).toBe(GET_READY_MS);
  });

  it('work(i>0, 1) → restBetweenExercises(i) (crosses exercise boundary)', () => {
    let state = initialState(
      queueOf(GOBLET_SQUAT, ROMANIAN_DEADLIFT),
      [],
      SESSION_START_MS,
    );
    // Advance through all of exercise 0 + between-exercises rest to land on work(1,1).
    state = reduce(state, { type: 'tick' }, endOfPhase(state) + 1); // work(0,1)
    state = reduce(state, { type: 'tick' }, endOfPhase(state) + 1); // rest(0,1)
    state = reduce(state, { type: 'tick' }, endOfPhase(state) + 1); // work(0,2)
    state = reduce(state, { type: 'tick' }, endOfPhase(state) + 1); // rest(0,2)
    state = reduce(state, { type: 'tick' }, endOfPhase(state) + 1); // work(0,3)
    state = reduce(state, { type: 'tick' }, endOfPhase(state) + 1); // restBetweenExercises(1)
    state = reduce(state, { type: 'tick' }, endOfPhase(state) + 1); // work(1,1)
    expect(state.phase).toEqual({ kind: 'work', queueIndex: 1, setNumber: 1 });

    state = reduce(state, { type: 'skipBack' }, SESSION_START_MS + 9_999_999);
    expect(state.phase).toEqual({
      kind: 'restBetweenExercises',
      queueIndex: 1,
    });
    expect(state.phaseDurationMs).toBe(STRENGTH_BETWEEN_MS);
  });

  it('restBetweenExercises(i) → work(i-1, sets) (crosses exercise boundary)', () => {
    let state = initialState(
      queueOf(GOBLET_SQUAT, ROMANIAN_DEADLIFT),
      [],
      SESSION_START_MS,
    );
    state = reduce(state, { type: 'tick' }, endOfPhase(state) + 1); // work(0,1)
    state = reduce(state, { type: 'tick' }, endOfPhase(state) + 1); // rest(0,1)
    state = reduce(state, { type: 'tick' }, endOfPhase(state) + 1); // work(0,2)
    state = reduce(state, { type: 'tick' }, endOfPhase(state) + 1); // rest(0,2)
    state = reduce(state, { type: 'tick' }, endOfPhase(state) + 1); // work(0,3)
    state = reduce(state, { type: 'tick' }, endOfPhase(state) + 1); // restBetweenExercises(1)
    expect(state.phase).toEqual({
      kind: 'restBetweenExercises',
      queueIndex: 1,
    });

    state = reduce(state, { type: 'skipBack' }, SESSION_START_MS + 9_999_999);
    const prevSets = exerciseBySlug[GOBLET_SQUAT]!.sets;
    expect(state.phase).toEqual({
      kind: 'work',
      queueIndex: 0,
      setNumber: prevSets,
    });
    expect(state.phaseDurationMs).toBe(STRENGTH_WORK_MS);
  });

  it('restBetweenSets(i, setNumber) → work(i, setNumber) reset to full', () => {
    let state = initialState(queueOf(GOBLET_SQUAT), [], SESSION_START_MS);
    state = reduce(state, { type: 'tick' }, endOfPhase(state) + 1); // work(0,1)
    state = reduce(state, { type: 'tick' }, endOfPhase(state) + 1); // rest(0,1)
    const skipBackAt = SESSION_START_MS + 100_000;
    state = reduce(state, { type: 'skipBack' }, skipBackAt);
    expect(state.phase).toEqual({ kind: 'work', queueIndex: 0, setNumber: 1 });
    expect(state.phaseDurationMs).toBe(STRENGTH_WORK_MS);
    expect(msLeft(state, skipBackAt)).toBe(STRENGTH_WORK_MS);
  });
});

describe('reducer — nudge', () => {
  it('+15s extends phaseDurationMs', () => {
    let state = initialState(queueOf(GOBLET_SQUAT), [], SESSION_START_MS);
    state = reduce(state, { type: 'tick' }, endOfPhase(state) + 1); // work(0,1)
    const beforeDurationMs = state.phaseDurationMs;
    state = reduce(
      state,
      { type: 'nudge', deltaMs: 15_000 },
      SESSION_START_MS + GET_READY_MS + 5_000,
    );
    expect(state.phaseDurationMs).toBe(beforeDurationMs + 15_000);
    expect(state.phase.kind).toBe('work');
  });

  it('-15s that pushes msLeft below zero triggers transition', () => {
    let state = initialState(queueOf(GOBLET_SQUAT), [], SESSION_START_MS);
    state = reduce(state, { type: 'tick' }, endOfPhase(state) + 1); // work(0,1), 30s
    // 28s in → msLeft = 2s. Nudging -15s pushes msLeft to -13s → transition.
    const nudgeAt = state.phaseStartedAt + 28_000;
    state = reduce(state, { type: 'nudge', deltaMs: -15_000 }, nudgeAt);
    expect(state.phase).toEqual({
      kind: 'restBetweenSets',
      queueIndex: 0,
      setNumber: 1,
    });
  });
});

describe('reducer — pause anchor advance', () => {
  it('pause + unpause advances phaseStartedAt by the gap', () => {
    let state = initialState(queueOf(GOBLET_SQUAT), [], SESSION_START_MS);
    state = reduce(state, { type: 'tick' }, endOfPhase(state) + 1); // work(0,1)
    const originalPhaseStartedAt = state.phaseStartedAt;
    const pauseAt = originalPhaseStartedAt + 10_000;
    state = reduce(state, { type: 'togglePause' }, pauseAt);
    expect(state.pausedAt).toBe(pauseAt);
    expect(msLeft(state, pauseAt + 1_000_000)).toBe(STRENGTH_WORK_MS - 10_000);

    const resumeAt = pauseAt + 60_000;
    state = reduce(state, { type: 'togglePause' }, resumeAt);
    expect(state.pausedAt).toBeNull();
    expect(state.phaseStartedAt).toBe(originalPhaseStartedAt + 60_000);
    expect(msLeft(state, resumeAt)).toBe(STRENGTH_WORK_MS - 10_000);
  });
});

describe('reducer — visibility', () => {
  it('hidden during work suspends the clock; visible advances the anchor', () => {
    let state = initialState(queueOf(GOBLET_SQUAT), [], SESSION_START_MS);
    state = reduce(state, { type: 'tick' }, endOfPhase(state) + 1); // work(0,1)
    const originalPhaseStartedAt = state.phaseStartedAt;
    const hiddenAt = originalPhaseStartedAt + 5_000;
    state = reduce(state, { type: 'visibilityChange', hidden: true }, hiddenAt);
    expect(state.hiddenAt).toBe(hiddenAt);
    expect(msLeft(state, hiddenAt + 60_000)).toBe(STRENGTH_WORK_MS - 5_000);

    const visibleAt = hiddenAt + 45_000;
    state = reduce(
      state,
      { type: 'visibilityChange', hidden: false },
      visibleAt,
    );
    expect(state.hiddenAt).toBeNull();
    expect(state.phaseStartedAt).toBe(originalPhaseStartedAt + 45_000);
    expect(msLeft(state, visibleAt)).toBe(STRENGTH_WORK_MS - 5_000);
  });

  it('hidden during restBetweenSets elapses naturally', () => {
    let state = initialState(queueOf(GOBLET_SQUAT), [], SESSION_START_MS);
    state = reduce(state, { type: 'tick' }, endOfPhase(state) + 1); // work(0,1)
    state = reduce(state, { type: 'tick' }, endOfPhase(state) + 1); // rest(0,1)
    const restStartedAt = state.phaseStartedAt;
    state = reduce(
      state,
      { type: 'visibilityChange', hidden: true },
      restStartedAt + 10_000,
    );
    expect(state.hiddenAt).toBeNull();
    state = reduce(
      state,
      { type: 'visibilityChange', hidden: false },
      restStartedAt + 70_000,
    );
    expect(msLeft(state, restStartedAt + 70_000)).toBe(
      STRENGTH_REST_MS - 70_000,
    );
  });

  it('visibility while paused does not double-advance', () => {
    let state = initialState(queueOf(GOBLET_SQUAT), [], SESSION_START_MS);
    state = reduce(state, { type: 'tick' }, endOfPhase(state) + 1); // work(0,1)
    const originalPhaseStartedAt = state.phaseStartedAt;
    state = reduce(
      state,
      { type: 'togglePause' },
      originalPhaseStartedAt + 5_000,
    );
    const pausedPhaseStartedAt = state.phaseStartedAt;
    state = reduce(
      state,
      { type: 'visibilityChange', hidden: true },
      originalPhaseStartedAt + 8_000,
    );
    state = reduce(
      state,
      { type: 'visibilityChange', hidden: false },
      originalPhaseStartedAt + 100_000,
    );
    expect(state.phaseStartedAt).toBe(pausedPhaseStartedAt);
  });
});

describe('reducer — endSession', () => {
  it('→ done immediately', () => {
    let state = initialState(
      queueOf(GOBLET_SQUAT, ROMANIAN_DEADLIFT),
      [],
      SESSION_START_MS,
    );
    state = reduce(state, { type: 'tick' }, endOfPhase(state) + 1);
    state = reduce(state, { type: 'endSession' }, SESSION_START_MS + 100_000);
    expect(state.phase).toEqual({ kind: 'done' });
  });

  it('is a no-op once already done', () => {
    let state = initialState([], [], SESSION_START_MS);
    state = reduce(state, { type: 'tick' }, endOfPhase(state) + 1);
    expect(state.phase).toEqual({ kind: 'done' });
    const before = state;
    state = reduce(state, { type: 'endSession' }, SESSION_START_MS + 100_000);
    expect(state).toBe(before);
  });
});
