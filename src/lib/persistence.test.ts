import { beforeEach, describe, expect, it } from 'vitest';
import { initialState, reduce, type Action, type State } from '@/lib/machine';
import {
  appendEvent,
  clearActive,
  createActive,
  loadActive,
  readActuals,
  setActual,
} from '@/lib/persistence';

beforeEach(() => {
  const store = new Map<string, string>();
  (globalThis as { localStorage: Storage }).localStorage = {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => {
      store.set(key, value);
    },
    removeItem: (key: string) => {
      store.delete(key);
    },
    clear: () => store.clear(),
    key: (index: number) => Array.from(store.keys())[index] ?? null,
    get length() {
      return store.size;
    },
  } as Storage;
});

const GOBLET_SQUAT = 'goblet-squat';
const ROMANIAN_DEADLIFT = 'romanian-deadlift';
const SESSION_START_MS = 1_000_000;

describe('persistence', () => {
  it('createActive writes a fresh session', () => {
    const persisted = createActive(
      [{ slug: GOBLET_SQUAT }],
      [],
      SESSION_START_MS,
    );
    expect(persisted.events).toEqual([]);
    expect(persisted.lastEventAt).toBe(SESSION_START_MS);

    const loaded = loadActive(SESSION_START_MS + 1000);
    expect(loaded.status).toBe('ok');
  });

  it('replay equals direct reduce over the same events', () => {
    const queue = [{ slug: GOBLET_SQUAT }, { slug: ROMANIAN_DEADLIFT }];
    createActive(queue, [], SESSION_START_MS);

    const events: { action: Action; atMs: number }[] = [
      { action: { type: 'togglePause' }, atMs: SESSION_START_MS + 10_000 },
      { action: { type: 'togglePause' }, atMs: SESSION_START_MS + 20_000 },
      { action: { type: 'skipForward' }, atMs: SESSION_START_MS + 25_000 },
      {
        action: { type: 'nudge', deltaMs: 15_000 },
        atMs: SESSION_START_MS + 30_000,
      },
      { action: { type: 'blocked' }, atMs: SESSION_START_MS + 40_000 },
    ];

    // Mirror replay's tickToTime catch-up: auto-advance up to each event before
    // applying it. Otherwise direct-reduce would carry stale getReady state past
    // the moment it would have naturally ended.
    function applyTicks(state: State, atMs: number): State {
      for (let i = 0; i < 1000; i++) {
        const next = reduce(state, { type: 'tick' }, atMs);
        if (next === state) return state;
        state = next;
      }
      return state;
    }

    let directState: State = initialState(queue, [], SESSION_START_MS);
    for (const event of events) {
      directState = applyTicks(directState, event.atMs);
      directState = reduce(directState, event.action, event.atMs);
      if (event.action.type !== 'tick') {
        appendEvent(event.action, event.atMs);
      }
    }

    const replayAt = SESSION_START_MS + 41_000;
    const expectedFinal = applyTicks(directState, replayAt);
    const result = loadActive(replayAt);
    expect(result.status).toBe('ok');
    if (result.status !== 'ok') throw new Error('unreachable');
    expect(result.state).toEqual(expectedFinal);
  });

  it('staleness: lastEventAt > 6h ago is flagged stale', () => {
    createActive([{ slug: GOBLET_SQUAT }], [], SESSION_START_MS);
    const SIX_HOURS_MS = 6 * 60 * 60 * 1000;
    const result = loadActive(SESSION_START_MS + SIX_HOURS_MS + 1);
    expect(result.status).toBe('stale');
  });

  it('schema mismatch: unknown slug → schemaMismatch', () => {
    createActive([{ slug: 'unknown-exercise' }], [], SESSION_START_MS);
    const result = loadActive(SESSION_START_MS + 1000);
    expect(result.status).toBe('schemaMismatch');
  });

  it('clearActive removes the persisted session', () => {
    createActive([{ slug: GOBLET_SQUAT }], [], SESSION_START_MS);
    expect(loadActive(SESSION_START_MS + 1).status).toBe('ok');
    clearActive();
    expect(loadActive(SESSION_START_MS + 1).status).toBe('none');
  });

  it('setActual writes per slug and survives reload', () => {
    createActive(
      [{ slug: GOBLET_SQUAT }, { slug: ROMANIAN_DEADLIFT }],
      [],
      SESSION_START_MS,
    );
    setActual(GOBLET_SQUAT, { weightKg: 22.5, reps: 6 });
    setActual(ROMANIAN_DEADLIFT, { reps: 8 });
    const actuals = readActuals();
    expect(actuals[GOBLET_SQUAT]).toEqual({ weightKg: 22.5, reps: 6 });
    expect(actuals[ROMANIAN_DEADLIFT]).toEqual({ reps: 8 });

    const loaded = loadActive(SESSION_START_MS + 1000);
    expect(loaded.status).toBe('ok');
    if (loaded.status !== 'ok') throw new Error('unreachable');
    expect(loaded.persisted.actuals?.[GOBLET_SQUAT]).toEqual({
      weightKg: 22.5,
      reps: 6,
    });
  });

  it('setActual merges partial updates (e.g. deload decision separately)', () => {
    createActive([{ slug: GOBLET_SQUAT }], [], SESSION_START_MS);
    setActual(GOBLET_SQUAT, { weightKg: 20, reps: 8 });
    setActual(GOBLET_SQUAT, { deloadDecision: 'declined' });
    const actuals = readActuals();
    expect(actuals[GOBLET_SQUAT]).toEqual({
      weightKg: 20,
      reps: 8,
      deloadDecision: 'declined',
    });
  });

  it('appendEvent updates lastEventAt for staleness window', () => {
    createActive([{ slug: GOBLET_SQUAT }], [], SESSION_START_MS);
    const SIX_HOURS_MS = 6 * 60 * 60 * 1000;
    appendEvent(
      { type: 'togglePause' },
      SESSION_START_MS + SIX_HOURS_MS - 1_000,
    );
    const result = loadActive(SESSION_START_MS + SIX_HOURS_MS + 5_000);
    // lastEventAt advanced by appendEvent → elapsed since lastEvent < 6h → ok
    expect(result.status).toBe('ok');
  });
});
