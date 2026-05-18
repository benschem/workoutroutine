import { beforeEach, describe, expect, it } from 'vitest';
import {
  appendOutcome,
  appendSessionRecord,
  deleteSessionRecord,
  getRecentOutcomes,
  getSessionHistory,
  getWorkingWeight,
  restoreSessionRecord,
  sessionsInLastNDays,
  setWorkingWeight,
  type SessionRecord,
} from '@/lib/storage';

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

const NOW = 1_700_000_000_000;
const MS_PER_DAY = 24 * 60 * 60 * 1000;

function record(overrides: Partial<SessionRecord> = {}): SessionRecord {
  return {
    at: NOW,
    location: 'gym',
    durationMs: 24 * 60 * 1000,
    completedCount: 5,
    removedCount: 0,
    ...overrides,
  };
}

describe('session history', () => {
  it('getSessionHistory returns [] when none stored', () => {
    expect(getSessionHistory()).toEqual([]);
  });

  it('appendSessionRecord persists across reads', () => {
    appendSessionRecord(record({ at: NOW - MS_PER_DAY }));
    appendSessionRecord(record({ at: NOW, location: 'home' }));
    const all = getSessionHistory();
    expect(all).toHaveLength(2);
    expect(all[0]!.location).toBe('gym');
    expect(all[1]!.location).toBe('home');
  });

  it('caps stored history at 500 entries (rolling)', () => {
    for (let i = 0; i < 510; i++) {
      appendSessionRecord(record({ at: NOW + i, completedCount: i }));
    }
    const all = getSessionHistory();
    expect(all).toHaveLength(500);
    // Oldest 10 dropped — the first remaining entry should be the 11th appended.
    expect(all[0]!.completedCount).toBe(10);
    expect(all[499]!.completedCount).toBe(509);
  });

  it('sessionsInLastNDays filters by cutoff', () => {
    appendSessionRecord(record({ at: NOW - 40 * MS_PER_DAY }));
    appendSessionRecord(record({ at: NOW - 10 * MS_PER_DAY }));
    appendSessionRecord(record({ at: NOW - 1 * MS_PER_DAY }));

    const last30 = sessionsInLastNDays(30, NOW);
    expect(last30).toHaveLength(2);

    const last7 = sessionsInLastNDays(7, NOW);
    expect(last7).toHaveLength(1);

    const last100 = sessionsInLastNDays(100, NOW);
    expect(last100).toHaveLength(3);
  });

  it('ignores malformed JSON in storage', () => {
    localStorage.setItem('gym:sessionHistory', '{not-json');
    expect(getSessionHistory()).toEqual([]);
  });

  it('drops entries with malformed shape', () => {
    localStorage.setItem(
      'gym:sessionHistory',
      JSON.stringify([
        {
          at: NOW,
          location: 'gym',
          durationMs: 1,
          completedCount: 1,
          removedCount: 0,
        },
        { at: 'no', location: 'gym' },
        { location: 'mars', at: NOW },
      ]),
    );
    const all = getSessionHistory();
    expect(all).toHaveLength(1);
  });

  it('deleteSessionRecord removes only the matching record', () => {
    appendSessionRecord(record({ at: NOW - 2 * MS_PER_DAY }));
    appendSessionRecord(record({ at: NOW - MS_PER_DAY, location: 'home' }));
    appendSessionRecord(record({ at: NOW }));
    deleteSessionRecord(NOW - MS_PER_DAY);
    const all = getSessionHistory();
    expect(all).toHaveLength(2);
    expect(all.map((r) => r.at)).toEqual([NOW - 2 * MS_PER_DAY, NOW]);
  });

  it('deleteSessionRecord on missing at is a no-op', () => {
    appendSessionRecord(record({ at: NOW }));
    deleteSessionRecord(NOW + 999);
    const all = getSessionHistory();
    expect(all).toHaveLength(1);
    expect(all[0]!.at).toBe(NOW);
  });

  it('restoreSessionRecord inserts in chronological order', () => {
    appendSessionRecord(record({ at: NOW - 3 * MS_PER_DAY }));
    appendSessionRecord(record({ at: NOW - MS_PER_DAY }));
    appendSessionRecord(record({ at: NOW }));
    restoreSessionRecord(
      record({ at: NOW - 2 * MS_PER_DAY, location: 'home' }),
    );
    const all = getSessionHistory();
    expect(all.map((r) => r.at)).toEqual([
      NOW - 3 * MS_PER_DAY,
      NOW - 2 * MS_PER_DAY,
      NOW - MS_PER_DAY,
      NOW,
    ]);
    expect(all[1]!.location).toBe('home');
  });

  it('delete then restore round-trips to the original state', () => {
    appendSessionRecord(record({ at: NOW - 2 * MS_PER_DAY }));
    const middle = record({ at: NOW - MS_PER_DAY, location: 'home' });
    appendSessionRecord(middle);
    appendSessionRecord(record({ at: NOW }));
    const before = getSessionHistory();

    deleteSessionRecord(middle.at);
    restoreSessionRecord(middle);

    expect(getSessionHistory()).toEqual(before);
  });
});

describe('working weights', () => {
  it('returns null when nothing stored', () => {
    expect(getWorkingWeight('goblet-squat', 'gym')).toBeNull();
    expect(getWorkingWeight('goblet-squat', 'home')).toBeNull();
  });

  it('round-trips per slug and location', () => {
    setWorkingWeight('goblet-squat', 'gym', 22.5);
    setWorkingWeight('romanian-deadlift', 'gym', 32.5);
    expect(getWorkingWeight('goblet-squat', 'gym')).toBe(22.5);
    expect(getWorkingWeight('romanian-deadlift', 'gym')).toBe(32.5);
    expect(getWorkingWeight('goblet-squat', 'home')).toBeNull();
  });

  it('keeps gym and home weights independent for the same slug', () => {
    setWorkingWeight('push-up', 'gym', 5);
    setWorkingWeight('push-up', 'home', 10);
    expect(getWorkingWeight('push-up', 'gym')).toBe(5);
    expect(getWorkingWeight('push-up', 'home')).toBe(10);
  });

  it('overwrites a prior value on the same key', () => {
    setWorkingWeight('goblet-squat', 'gym', 20);
    setWorkingWeight('goblet-squat', 'gym', 22.5);
    expect(getWorkingWeight('goblet-squat', 'gym')).toBe(22.5);
  });

  it('ignores non-finite values', () => {
    setWorkingWeight('goblet-squat', 'gym', 20);
    setWorkingWeight('goblet-squat', 'gym', Number.NaN);
    expect(getWorkingWeight('goblet-squat', 'gym')).toBe(20);
  });

  it('ignores malformed JSON in storage', () => {
    localStorage.setItem('gym:workingWeights', '{not-json');
    expect(getWorkingWeight('goblet-squat', 'gym')).toBeNull();
  });

  it('drops malformed entries when reading', () => {
    localStorage.setItem(
      'gym:workingWeights',
      JSON.stringify({
        'goblet-squat': { gym: 20, home: 'nope' },
        'romanian-deadlift': null,
      }),
    );
    expect(getWorkingWeight('goblet-squat', 'gym')).toBe(20);
    expect(getWorkingWeight('goblet-squat', 'home')).toBeNull();
    expect(getWorkingWeight('romanian-deadlift', 'gym')).toBeNull();
  });
});

describe('exercise outcomes', () => {
  it('returns [] when none stored', () => {
    expect(getRecentOutcomes('goblet-squat', 'gym')).toEqual([]);
  });

  it('appends and returns most-recent first', () => {
    appendOutcome('goblet-squat', 'gym', 'progress', NOW - 2000);
    appendOutcome('goblet-squat', 'gym', 'hold', NOW - 1000);
    appendOutcome('goblet-squat', 'gym', 'deload-suggested', NOW);
    const recent = getRecentOutcomes('goblet-squat', 'gym');
    expect(recent.map((r) => r.outcome)).toEqual([
      'deload-suggested',
      'hold',
      'progress',
    ]);
  });

  it('filters by location', () => {
    appendOutcome('goblet-squat', 'gym', 'hold', NOW - 1000);
    appendOutcome('goblet-squat', 'home', 'progress', NOW);
    expect(
      getRecentOutcomes('goblet-squat', 'gym').map((r) => r.outcome),
    ).toEqual(['hold']);
    expect(
      getRecentOutcomes('goblet-squat', 'home').map((r) => r.outcome),
    ).toEqual(['progress']);
  });

  it('caps stored outcomes at 10 per slug (rolling)', () => {
    for (let i = 0; i < 15; i++) {
      appendOutcome(
        'goblet-squat',
        'gym',
        i % 2 === 0 ? 'progress' : 'hold',
        NOW + i,
      );
    }
    const recent = getRecentOutcomes('goblet-squat', 'gym', 20);
    expect(recent).toHaveLength(10);
    // Newest first; the very newest is at NOW+14 — index 14 is even → progress
    expect(recent[0]!.at).toBe(NOW + 14);
  });

  it('respects the limit argument', () => {
    appendOutcome('goblet-squat', 'gym', 'hold', NOW - 2000);
    appendOutcome('goblet-squat', 'gym', 'hold', NOW - 1000);
    appendOutcome('goblet-squat', 'gym', 'progress', NOW);
    expect(getRecentOutcomes('goblet-squat', 'gym', 1)).toHaveLength(1);
    expect(getRecentOutcomes('goblet-squat', 'gym', 2)).toHaveLength(2);
  });

  it('ignores malformed JSON', () => {
    localStorage.setItem('gym:exerciseOutcomes', '{not-json');
    expect(getRecentOutcomes('goblet-squat', 'gym')).toEqual([]);
  });
});
