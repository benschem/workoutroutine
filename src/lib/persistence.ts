import { exerciseBySlug } from '@/data/session';
import {
  initialState,
  reduce,
  type Action,
  type PersistableAction,
  type QueueSlug,
  type State,
} from '@/lib/machine';

const STORAGE_KEY = 'gym:activeSession';
const STALE_AFTER_MS = 6 * 60 * 60 * 1000;

export type ActualEntry = {
  weightKg?: number;
  reps?: number;
  deloadDecision?: 'taken' | 'declined';
};

export type PersistedSession = {
  schemaVersion: 1;
  sessionStartedAt: number;
  initialQueue: QueueSlug[];
  removedSlugs: string[];
  events: { at: number; action: PersistableAction }[];
  lastEventAt: number;
  actuals?: Record<string, ActualEntry>;
};

function getStorage(): Storage | null {
  if (typeof localStorage === 'undefined') return null;
  return localStorage;
}

function readRaw(): PersistedSession | null {
  const storage = getStorage();
  if (!storage) return null;
  const stored = storage.getItem(STORAGE_KEY);
  if (!stored) return null;
  try {
    const parsed = JSON.parse(stored) as PersistedSession;
    if (parsed.schemaVersion !== 1) return null;
    return parsed;
  } catch {
    return null;
  }
}

function writeRaw(persisted: PersistedSession): void {
  const storage = getStorage();
  if (!storage) return;
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(persisted));
  } catch {
    // QuotaExceeded or other write failure — best-effort.
  }
}

export function createActive(
  initialQueue: QueueSlug[],
  removedSlugs: string[],
  nowMs: number = Date.now(),
): PersistedSession {
  const persisted: PersistedSession = {
    schemaVersion: 1,
    sessionStartedAt: nowMs,
    initialQueue,
    removedSlugs,
    events: [],
    lastEventAt: nowMs,
    actuals: {},
  };
  writeRaw(persisted);
  return persisted;
}

export function setActual(slug: string, value: Partial<ActualEntry>): void {
  const persisted = readRaw();
  if (!persisted) return;
  const current = persisted.actuals?.[slug] ?? {};
  const merged: ActualEntry = { ...current, ...value };
  persisted.actuals = { ...(persisted.actuals ?? {}), [slug]: merged };
  writeRaw(persisted);
}

export function readActuals(): Record<string, ActualEntry> {
  const persisted = readRaw();
  return persisted?.actuals ?? {};
}

export function appendEvent(
  action: PersistableAction,
  nowMs: number = Date.now(),
): void {
  const persisted = readRaw();
  if (!persisted) return;
  persisted.events.push({ at: nowMs, action });
  persisted.lastEventAt = nowMs;
  writeRaw(persisted);
}

// Strip any endSession events so a replay produces the pre-end state, used
// when resuming from the done screen after an early exit.
export function dropEndSessionEvents(): boolean {
  const persisted = readRaw();
  if (!persisted) return false;
  const filtered = persisted.events.filter(
    (e) => e.action.type !== 'endSession',
  );
  if (filtered.length === persisted.events.length) return false;
  writeRaw({ ...persisted, events: filtered });
  return true;
}

export function clearActive(): void {
  const storage = getStorage();
  if (!storage) return;
  try {
    storage.removeItem(STORAGE_KEY);
  } catch {
    // ignore
  }
}

export type LoadResult =
  | { status: 'none' }
  | { status: 'stale'; persisted: PersistedSession }
  | { status: 'schemaMismatch'; persisted: PersistedSession }
  | { status: 'ok'; persisted: PersistedSession; state: State };

export function loadActive(nowMs: number = Date.now()): LoadResult {
  const persisted = readRaw();
  if (!persisted) return { status: 'none' };
  if (nowMs - persisted.lastEventAt > STALE_AFTER_MS) {
    return { status: 'stale', persisted };
  }
  const allReferencedSlugs = new Set<string>([
    ...persisted.initialQueue.map((entry) => entry.slug),
    ...persisted.removedSlugs,
  ]);
  for (const slug of allReferencedSlugs) {
    if (!exerciseBySlug[slug]) {
      return { status: 'schemaMismatch', persisted };
    }
  }
  return { status: 'ok', persisted, state: replay(persisted, nowMs) };
}

// Apply ticks until the reducer stops advancing. Each tick at `nowMs`
// advances at most one phase (anchored at the natural transition moment),
// so multiple ticks are needed to catch a long-elapsed session up to now.
function tickToTime(state: State, nowMs: number): State {
  // Hard upper bound: 2 ticks per slug × sets × 4 (work + rest + getReady + done)
  // is more than enough for any plausible session. Guards against an unforeseen
  // fixpoint failure.
  for (let i = 0; i < 1000; i++) {
    const next = reduce(state, { type: 'tick' }, nowMs);
    if (next === state) return state;
    state = next;
  }
  return state;
}

export function replay(
  persisted: PersistedSession,
  nowMs: number = Date.now(),
): State {
  let state = initialState(
    persisted.initialQueue,
    persisted.removedSlugs,
    persisted.sessionStartedAt,
  );
  for (const event of persisted.events) {
    // Catch up the auto-advance progression to this event's timestamp before
    // applying it, so the event sees the same state the live system did.
    state = tickToTime(state, event.at);
    state = reduce(state, event.action as Action, event.at);
  }
  state = tickToTime(state, nowMs);
  return state;
}
