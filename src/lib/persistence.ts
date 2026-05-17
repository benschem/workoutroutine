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

export type PersistedSession = {
  schemaVersion: 1;
  sessionStartedAt: number;
  initialQueue: QueueSlug[];
  removedSlugs: string[];
  events: { at: number; action: PersistableAction }[];
  lastEventAt: number;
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
  nowMs: number = Date.now()
): PersistedSession {
  const persisted: PersistedSession = {
    schemaVersion: 1,
    sessionStartedAt: nowMs,
    initialQueue,
    removedSlugs,
    events: [],
    lastEventAt: nowMs,
  };
  writeRaw(persisted);
  return persisted;
}

export function appendEvent(
  action: PersistableAction,
  nowMs: number = Date.now()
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

export function replay(
  persisted: PersistedSession,
  nowMs: number = Date.now()
): State {
  let state = initialState(
    persisted.initialQueue,
    persisted.removedSlugs,
    persisted.sessionStartedAt
  );
  for (const event of persisted.events) {
    state = reduce(state, event.action as Action, event.at);
  }
  state = reduce(state, { type: 'tick' }, nowMs);
  return state;
}
