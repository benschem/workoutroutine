import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  _resetForTesting,
  _setConfigForTesting,
  _setFetcherForTesting,
  bootstrap,
  flush,
  initSync,
  pushDeleteSession,
  pushMeta,
  pushOutcome,
  pushSession,
  pushWorkingWeight,
  type PendingOp,
} from '@/lib/sync';

const QUEUE_KEY = 'gym:syncQueue';
const SESSION_HISTORY_KEY = 'gym:sessionHistory';
const WORKING_WEIGHTS_KEY = 'gym:workingWeights';
const EXERCISE_OUTCOMES_KEY = 'gym:exerciseOutcomes';
const LAST_WORKED_OUT_KEY = 'gym:lastWorkedOutAt';
const LAST_LOCATION_KEY = 'gym:lastLocation';

function installLocalStorage(): void {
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
}

function makeResponse(status = 200, body: unknown = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function readQueue(): PendingOp[] {
  const raw = localStorage.getItem(QUEUE_KEY);
  return raw ? (JSON.parse(raw) as PendingOp[]) : [];
}

beforeEach(() => {
  installLocalStorage();
  _resetForTesting();
  _setConfigForTesting({
    base: 'https://api.example.test',
    user: 'u',
    pass: 'p',
  });
});

describe('push helpers enqueue ops', () => {
  it('pushSession enqueues a session op', () => {
    // Block the network so flush halts and the op stays queued.
    _setFetcherForTesting(vi.fn(async () => makeResponse(500)));
    pushSession({
      at: 1,
      location: 'gym',
      completedCount: 5,
      removedCount: 0,
      entries: [],
    });
    const q = readQueue();
    expect(q).toHaveLength(1);
    expect(q[0]!.kind).toBe('session');
  });

  it('pushMeta skips empty patches', () => {
    _setFetcherForTesting(vi.fn(async () => makeResponse(500)));
    pushMeta({});
    expect(readQueue()).toHaveLength(0);
  });

  it('skips entirely when config is null', () => {
    _setConfigForTesting(null);
    const fetcher = vi.fn(async () => makeResponse(200));
    _setFetcherForTesting(fetcher);
    pushSession({
      at: 1,
      location: 'gym',
      completedCount: 5,
      removedCount: 0,
    });
    pushOutcome('goblet-squat', 'gym', 'progress', 1);
    pushWorkingWeight('goblet-squat', 'gym', 22.5);
    pushDeleteSession(1);
    pushMeta({ lastLocation: 'home' });
    expect(readQueue()).toHaveLength(0);
    expect(fetcher).not.toHaveBeenCalled();
  });
});

describe('flush', () => {
  it('halts on first failure; remaining ops stay queued', async () => {
    // Three ops in the queue; fetcher fails on the very first call.
    const fetcher = vi.fn(async () => makeResponse(500));
    _setFetcherForTesting(fetcher);

    // Pre-seed the queue directly to avoid triggering flushes via push*.
    localStorage.setItem(
      QUEUE_KEY,
      JSON.stringify([
        {
          kind: 'session',
          record: {
            at: 1,
            location: 'gym',
            completedCount: 5,
            removedCount: 0,
            entries: [],
          },
        },
        { kind: 'deleteSession', at: 2 },
        { kind: 'meta', patch: { lastLocation: 'home' } },
      ]),
    );

    await flush();
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(readQueue()).toHaveLength(3);
  });

  it('retries the same op on subsequent flushes (idempotency by natural key)', async () => {
    let attempts = 0;
    const fetcher = vi.fn(
      async (_url: RequestInfo | URL, _init?: RequestInit) => {
        attempts += 1;
        return attempts === 1 ? makeResponse(500) : makeResponse(201);
      },
    );
    _setFetcherForTesting(fetcher);

    // Seed the queue directly so we control flush scheduling exactly.
    localStorage.setItem(
      QUEUE_KEY,
      JSON.stringify([
        {
          kind: 'session',
          record: {
            at: 1234,
            location: 'gym',
            completedCount: 5,
            removedCount: 0,
            entries: [],
          },
        },
      ]),
    );

    // First flush — dispatch fails → op stays queued.
    await flush();
    expect(readQueue()).toHaveLength(1);

    // Second flush — dispatch succeeds → op drained.
    await flush();
    expect(readQueue()).toHaveLength(0);

    // Both calls hit the same endpoint with the same body — server uses
    // ON CONFLICT(at) DO UPDATE to make the retry a no-op.
    expect(fetcher.mock.calls).toHaveLength(2);
    const firstCall = fetcher.mock.calls[0]!;
    const secondCall = fetcher.mock.calls[1]!;
    expect(firstCall[0]).toBe('https://api.example.test/api/sessions');
    expect(secondCall[0]).toBe('https://api.example.test/api/sessions');
    const firstBody = (firstCall[1] as RequestInit).body;
    const secondBody = (secondCall[1] as RequestInit).body;
    expect(firstBody).toBe(secondBody);
    expect(JSON.parse(firstBody as string).at).toBe(1234);
  });

  it('drains the queue in FIFO order on success', async () => {
    const urls: string[] = [];
    _setFetcherForTesting(
      vi.fn(async (url: RequestInfo | URL) => {
        urls.push(String(url));
        return makeResponse(201);
      }),
    );

    localStorage.setItem(
      QUEUE_KEY,
      JSON.stringify([
        {
          kind: 'session',
          record: {
            at: 1,
            location: 'gym',
            completedCount: 5,
            removedCount: 0,
            entries: [],
          },
        },
        { kind: 'deleteSession', at: 2 },
        { kind: 'meta', patch: { lastLocation: 'home' } },
      ]),
    );

    await flush();
    expect(readQueue()).toHaveLength(0);
    expect(urls).toEqual([
      'https://api.example.test/api/sessions',
      'https://api.example.test/api/sessions/2',
      'https://api.example.test/api/meta',
    ]);
  });
});

describe('bootstrap', () => {
  it('pulls server state when session history is empty', async () => {
    const fetcher = vi.fn(async (_url: RequestInfo | URL) =>
      makeResponse(200, {
        sessions: [
          {
            at: 1,
            location: 'gym',
            completedCount: 5,
            removedCount: 0,
            entries: [],
          },
        ],
        outcomes: {
          'goblet-squat': [{ location: 'gym', outcome: 'progress', at: 1 }],
        },
        workingWeights: { 'goblet-squat': { gym: 22.5 } },
        meta: { lastWorkedOutAt: 1, lastLocation: 'gym' },
      }),
    );
    _setFetcherForTesting(fetcher);

    await bootstrap();

    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(String(fetcher.mock.calls[0]![0])).toBe(
      'https://api.example.test/api/state',
    );
    expect(localStorage.getItem(SESSION_HISTORY_KEY)).toContain('"at":1');
    expect(localStorage.getItem(WORKING_WEIGHTS_KEY)).toContain('22.5');
    expect(localStorage.getItem(EXERCISE_OUTCOMES_KEY)).toContain('progress');
    expect(localStorage.getItem(LAST_WORKED_OUT_KEY)).toBe('1');
    expect(localStorage.getItem(LAST_LOCATION_KEY)).toBe('gym');
  });

  it('skips the network call when session history is non-empty', async () => {
    localStorage.setItem(
      SESSION_HISTORY_KEY,
      JSON.stringify([
        {
          at: 1,
          location: 'gym',
          completedCount: 5,
          removedCount: 0,
        },
      ]),
    );
    const fetcher = vi.fn(async () => makeResponse(200, { sessions: [] }));
    _setFetcherForTesting(fetcher);

    await bootstrap();

    expect(fetcher).not.toHaveBeenCalled();
  });
});

describe('initSync flush-before-bootstrap ordering', () => {
  it('drains the queue before fetching /api/state when both are needed', async () => {
    // Setup: queue has a pending session, but localStorage history is empty
    // (the Safari purge scenario from BACKEND.md §4).
    localStorage.setItem(
      QUEUE_KEY,
      JSON.stringify([
        {
          kind: 'session',
          record: {
            at: 999,
            location: 'gym',
            completedCount: 5,
            removedCount: 0,
            entries: [],
          },
        },
      ]),
    );

    const calls: string[] = [];
    _setFetcherForTesting(
      vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
        calls.push(`${init?.method ?? 'GET'} ${String(url)}`);
        if (String(url).endsWith('/api/state')) {
          return makeResponse(200, {
            sessions: [
              {
                at: 999,
                location: 'gym',
                completedCount: 5,
                removedCount: 0,
                entries: [],
              },
            ],
            outcomes: {},
            workingWeights: {},
            meta: { lastWorkedOutAt: null, lastLocation: null },
          });
        }
        return makeResponse(201);
      }),
    );

    await initSync();

    // The POST from the drained queue must precede the GET from bootstrap.
    expect(calls).toEqual([
      'POST https://api.example.test/api/sessions',
      'GET https://api.example.test/api/state',
    ]);
    expect(readQueue()).toHaveLength(0);
    expect(localStorage.getItem(SESSION_HISTORY_KEY)).toContain('999');
  });

  it('does not call /api/state when bootstrap finds local data after flush', async () => {
    // Queue has a session AND localStorage already has history.
    localStorage.setItem(
      SESSION_HISTORY_KEY,
      JSON.stringify([
        { at: 1, location: 'gym', completedCount: 5, removedCount: 0 },
      ]),
    );
    localStorage.setItem(
      QUEUE_KEY,
      JSON.stringify([
        {
          kind: 'session',
          record: {
            at: 2,
            location: 'home',
            completedCount: 3,
            removedCount: 1,
            entries: [],
          },
        },
      ]),
    );

    const calls: string[] = [];
    _setFetcherForTesting(
      vi.fn(async (url: RequestInfo | URL) => {
        calls.push(String(url));
        return makeResponse(201);
      }),
    );

    await initSync();

    expect(calls).toEqual(['https://api.example.test/api/sessions']);
  });
});
