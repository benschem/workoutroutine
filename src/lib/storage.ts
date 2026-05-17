import type { Location } from '@/data/session';

const LAST_WORKED_OUT_KEY = 'gym:lastWorkedOutAt';
const LAST_LOCATION_KEY = 'gym:lastLocation';
const SESSION_HISTORY_KEY = 'gym:sessionHistory';
const SESSION_HISTORY_CAP = 500;
const MS_PER_DAY = 24 * 60 * 60 * 1000;

export type SessionRecord = {
  at: number;
  location: Location;
  durationMs: number;
  completedCount: number;
  removedCount: number;
};

function getStorage(): Storage | null {
  if (typeof localStorage === 'undefined') return null;
  return localStorage;
}

export function getLastWorkedOutAt(): number | null {
  const storage = getStorage();
  if (!storage) return null;
  const stored = storage.getItem(LAST_WORKED_OUT_KEY);
  if (!stored) return null;
  const value = Number(stored);
  return Number.isFinite(value) ? value : null;
}

export function setLastWorkedOutAt(nowMs: number = Date.now()): void {
  const storage = getStorage();
  if (!storage) return;
  try {
    storage.setItem(LAST_WORKED_OUT_KEY, String(nowMs));
  } catch {
    // ignore
  }
}

export function daysSince(pastMs: number, nowMs: number = Date.now()): number {
  const elapsedMs = nowMs - pastMs;
  return Math.floor(elapsedMs / MS_PER_DAY);
}

export function getLastLocation(): Location {
  const storage = getStorage();
  if (!storage) return 'gym';
  const stored = storage.getItem(LAST_LOCATION_KEY);
  if (stored === 'gym' || stored === 'home') return stored;
  return 'gym';
}

export function setLastLocation(location: Location): void {
  const storage = getStorage();
  if (!storage) return;
  try {
    storage.setItem(LAST_LOCATION_KEY, location);
  } catch {
    // ignore
  }
}

export function getSessionHistory(): SessionRecord[] {
  const storage = getStorage();
  if (!storage) return [];
  const stored = storage.getItem(SESSION_HISTORY_KEY);
  if (!stored) return [];
  try {
    const parsed = JSON.parse(stored);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (r): r is SessionRecord =>
        r != null &&
        typeof r === 'object' &&
        typeof r.at === 'number' &&
        (r.location === 'gym' || r.location === 'home') &&
        typeof r.durationMs === 'number' &&
        typeof r.completedCount === 'number' &&
        typeof r.removedCount === 'number'
    );
  } catch {
    return [];
  }
}

export function appendSessionRecord(record: SessionRecord): void {
  const storage = getStorage();
  if (!storage) return;
  const history = getSessionHistory();
  history.push(record);
  // Rolling window — drop oldest when exceeding the cap.
  const trimmed =
    history.length > SESSION_HISTORY_CAP
      ? history.slice(history.length - SESSION_HISTORY_CAP)
      : history;
  try {
    storage.setItem(SESSION_HISTORY_KEY, JSON.stringify(trimmed));
  } catch {
    // ignore
  }
}

export function sessionsInLastNDays(
  n: number,
  nowMs: number = Date.now()
): SessionRecord[] {
  const cutoff = nowMs - n * MS_PER_DAY;
  return getSessionHistory().filter((r) => r.at >= cutoff);
}
