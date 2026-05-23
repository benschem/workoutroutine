// Sync model: localStorage is authoritative; we push-only, never pull after
// bootstrap. For multi-device, invert to server-authoritative with
// pull-on-focus — see BACKEND.md §8.

import type { Location } from '@/data/session';
import type { Outcome } from '@/lib/progression';
import type { SessionRecord, StoredOutcome } from '@/lib/storage';

const QUEUE_KEY = 'gym:syncQueue';
const QUEUE_CAP = 1000;

// Keep in sync with the keys in storage.ts. Duplicated to avoid an import
// cycle (storage.ts imports this module).
const SESSION_HISTORY_KEY = 'gym:sessionHistory';
const WORKING_WEIGHTS_KEY = 'gym:workingWeights';
const EXERCISE_OUTCOMES_KEY = 'gym:exerciseOutcomes';
const LAST_WORKED_OUT_KEY = 'gym:lastWorkedOutAt';
const LAST_LOCATION_KEY = 'gym:lastLocation';

export type MetaPatch = Partial<{
  lastWorkedOutAt: number;
  lastLocation: Location;
}>;

export type PendingOp =
  | { kind: 'session'; record: SessionRecord }
  | { kind: 'deleteSession'; at: number }
  | {
      kind: 'outcome';
      slug: string;
      location: Location;
      outcome: Outcome;
      at: number;
    }
  | { kind: 'workingWeight'; slug: string; location: Location; kg: number }
  | { kind: 'meta'; patch: MetaPatch };

type Config = { base: string; user: string; pass: string };

function readConfig(): Config | null {
  const env =
    (import.meta as ImportMeta & { env?: Record<string, string | undefined> })
      .env ?? {};
  const base = env.PUBLIC_API_BASE?.replace(/\/$/, '');
  const user = env.PUBLIC_API_USER;
  const pass = env.PUBLIC_API_PASS;
  if (!base || !user || !pass) return null;
  return { base, user, pass };
}

let config: Config | null = readConfig();
let fetcher: typeof fetch = (...args) => fetch(...args);
let flushing = false;
let flushRequested = false;

export function _setConfigForTesting(c: Config | null): void {
  config = c;
}
export function _setFetcherForTesting(fn: typeof fetch): void {
  fetcher = fn;
}
export function _resetForTesting(): void {
  config = readConfig();
  fetcher = (...args) => fetch(...args);
  flushing = false;
  flushRequested = false;
}

function getStorage(): Storage | null {
  if (typeof localStorage === 'undefined') return null;
  return localStorage;
}

function isPendingOp(v: unknown): v is PendingOp {
  if (v == null || typeof v !== 'object') return false;
  const kind = (v as { kind?: unknown }).kind;
  return (
    kind === 'session' ||
    kind === 'deleteSession' ||
    kind === 'outcome' ||
    kind === 'workingWeight' ||
    kind === 'meta'
  );
}

function readQueue(): PendingOp[] {
  const storage = getStorage();
  if (!storage) return [];
  const raw = storage.getItem(QUEUE_KEY);
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(isPendingOp);
  } catch {
    return [];
  }
}

function writeQueue(ops: PendingOp[]): void {
  const storage = getStorage();
  if (!storage) return;
  try {
    storage.setItem(QUEUE_KEY, JSON.stringify(ops));
  } catch {
    // ignore — localStorage quota or disabled storage
  }
}

function enqueue(op: PendingOp): void {
  const queue = readQueue();
  queue.push(op);
  if (queue.length > QUEUE_CAP) {
    const drop = queue.length - QUEUE_CAP;
    console.warn(
      `gym sync: dropping ${drop} oldest queued op(s) (cap ${QUEUE_CAP})`,
    );
    queue.splice(0, drop);
  }
  writeQueue(queue);
}

function authHeader(c: Config): string {
  return 'Basic ' + btoa(`${c.user}:${c.pass}`);
}

async function dispatch(c: Config, op: PendingOp): Promise<Response> {
  const headers: Record<string, string> = {
    Authorization: authHeader(c),
    'Content-Type': 'application/json',
  };
  switch (op.kind) {
    case 'session':
      return fetcher(`${c.base}/api/sessions`, {
        method: 'POST',
        headers,
        body: JSON.stringify(op.record),
      });
    case 'deleteSession':
      return fetcher(`${c.base}/api/sessions/${op.at}`, {
        method: 'DELETE',
        headers,
      });
    case 'outcome':
      return fetcher(`${c.base}/api/outcomes`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          slug: op.slug,
          location: op.location,
          outcome: op.outcome,
          at: op.at,
        }),
      });
    case 'workingWeight':
      return fetcher(
        `${c.base}/api/working-weight/${encodeURIComponent(op.slug)}/${op.location}`,
        {
          method: 'PUT',
          headers,
          body: JSON.stringify({ kg: op.kg }),
        },
      );
    case 'meta':
      return fetcher(`${c.base}/api/meta`, {
        method: 'PUT',
        headers,
        body: JSON.stringify(op.patch),
      });
  }
}

export async function flush(): Promise<void> {
  if (!config) return;
  if (flushing) {
    flushRequested = true;
    return;
  }
  flushing = true;
  try {
    do {
      flushRequested = false;
      let queue = readQueue();
      while (queue.length > 0) {
        const head = queue[0]!;
        let ok = false;
        try {
          const resp = await dispatch(config, head);
          ok = resp.ok;
        } catch {
          ok = false;
        }
        // Halt on first failure; remaining ops stay queued for the next
        // trigger (online event, next enqueue, next app load).
        if (!ok) return;
        // Re-read the queue in case enqueue() ran concurrently.
        queue = readQueue();
        queue.shift();
        writeQueue(queue);
      }
    } while (flushRequested);
  } finally {
    flushing = false;
  }
}

export function pushSession(record: SessionRecord): void {
  if (!config) return;
  enqueue({ kind: 'session', record });
  void flush();
}

export function pushDeleteSession(at: number): void {
  if (!config) return;
  enqueue({ kind: 'deleteSession', at });
  void flush();
}

export function pushOutcome(
  slug: string,
  location: Location,
  outcome: Outcome,
  at: number,
): void {
  if (!config) return;
  enqueue({ kind: 'outcome', slug, location, outcome, at });
  void flush();
}

export function pushWorkingWeight(
  slug: string,
  location: Location,
  kg: number,
): void {
  if (!config) return;
  enqueue({ kind: 'workingWeight', slug, location, kg });
  void flush();
}

export function pushMeta(patch: MetaPatch): void {
  if (!config) return;
  if (patch.lastWorkedOutAt === undefined && patch.lastLocation === undefined)
    return;
  enqueue({ kind: 'meta', patch });
  void flush();
}

type StatePayload = {
  sessions: SessionRecord[];
  outcomes: Record<string, StoredOutcome[]>;
  workingWeights: Record<string, { gym?: number; home?: number }>;
  meta: {
    lastWorkedOutAt: number | null;
    lastLocation: Location | null;
  };
};

async function fetchState(): Promise<StatePayload | null> {
  if (!config) return null;
  try {
    const resp = await fetcher(`${config.base}/api/state`, {
      headers: { Authorization: authHeader(config) },
    });
    if (!resp.ok) return null;
    return (await resp.json()) as StatePayload;
  } catch {
    return null;
  }
}

function seedFromState(state: StatePayload): void {
  const storage = getStorage();
  if (!storage) return;
  try {
    if (state.sessions.length > 0) {
      storage.setItem(SESSION_HISTORY_KEY, JSON.stringify(state.sessions));
    }
    if (Object.keys(state.outcomes).length > 0) {
      storage.setItem(EXERCISE_OUTCOMES_KEY, JSON.stringify(state.outcomes));
    }
    if (Object.keys(state.workingWeights).length > 0) {
      storage.setItem(
        WORKING_WEIGHTS_KEY,
        JSON.stringify(state.workingWeights),
      );
    }
    if (state.meta.lastWorkedOutAt != null) {
      storage.setItem(LAST_WORKED_OUT_KEY, String(state.meta.lastWorkedOutAt));
    }
    if (state.meta.lastLocation != null) {
      storage.setItem(LAST_LOCATION_KEY, state.meta.lastLocation);
    }
  } catch {
    // ignore
  }
}

export async function bootstrap(): Promise<void> {
  if (!config) return;
  const storage = getStorage();
  if (!storage) return;
  const existing = storage.getItem(SESSION_HISTORY_KEY);
  // Treat both "no key" and "empty array" as fresh-install.
  if (existing && existing !== '[]') return;
  const state = await fetchState();
  if (state) seedFromState(state);
}

// On every app load: drain the queue first, then bootstrap if local storage
// is empty. The ordering matters — see BACKEND.md §4.
export async function initSync(): Promise<void> {
  await flush();
  await bootstrap();
}

if (typeof window !== 'undefined') {
  window.addEventListener('online', () => {
    void flush();
  });
  void initSync();
}
