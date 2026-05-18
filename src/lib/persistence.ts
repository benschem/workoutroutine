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

// Sums pause + hidden-during-work intervals and subtracts from wall clock.
// Used by the Done screen to report "real" session time. Doesn't try to be
// perfect about a rare edge case where pause and visibility-hide overlap
// (which the reducer doesn't really support either).
export function computeEffectiveDuration(
  persisted: PersistedSession,
  nowMs: number = Date.now(),
): number {
  let state = initialState(
    persisted.initialQueue,
    persisted.removedSlugs,
    persisted.sessionStartedAt,
  );
  let totalPausedMs = 0;
  let totalHiddenWorkMs = 0;

  for (const event of persisted.events) {
    if (event.action.type === 'togglePause' && state.pausedAt !== null) {
      totalPausedMs += event.at - state.pausedAt;
    }
    if (
      event.action.type === 'visibilityChange' &&
      !event.action.hidden &&
      state.hiddenAt !== null
    ) {
      totalHiddenWorkMs += event.at - state.hiddenAt;
    }
    state = reduce(state, event.action as Action, event.at);
  }

  if (state.pausedAt !== null) {
    totalPausedMs += Math.max(0, nowMs - state.pausedAt);
  }
  if (state.hiddenAt !== null) {
    totalHiddenWorkMs += Math.max(0, nowMs - state.hiddenAt);
  }

  const wallClockMs = Math.max(0, nowMs - persisted.sessionStartedAt);
  return Math.max(0, wallClockMs - totalPausedMs - totalHiddenWorkMs);
}
