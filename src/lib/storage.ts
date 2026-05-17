import type { Location } from '@/data/session';

const LAST_WORKED_OUT_KEY = 'gym:lastWorkedOutAt';
const LAST_LOCATION_KEY = 'gym:lastLocation';
const SESSION_HISTORY_KEY = 'gym:sessionHistory';
const WORKING_WEIGHTS_KEY = 'gym:workingWeights';
const SESSION_HISTORY_CAP = 500;
const MS_PER_DAY = 24 * 60 * 60 * 1000;

type WorkingWeightEntry = { gym?: number; home?: number };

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

function readWorkingWeights(): Record<string, WorkingWeightEntry> {
  const storage = getStorage();
  if (!storage) return {};
  const stored = storage.getItem(WORKING_WEIGHTS_KEY);
  if (!stored) return {};
  try {
    const parsed = JSON.parse(stored);
    if (parsed == null || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const out: Record<string, WorkingWeightEntry> = {};
    for (const [slug, value] of Object.entries(parsed)) {
      if (value == null || typeof value !== 'object') continue;
      const entry: WorkingWeightEntry = {};
      const v = value as { gym?: unknown; home?: unknown };
      if (typeof v.gym === 'number' && Number.isFinite(v.gym)) entry.gym = v.gym;
      if (typeof v.home === 'number' && Number.isFinite(v.home)) entry.home = v.home;
      out[slug] = entry;
    }
    return out;
  } catch {
    return {};
  }
}

export function getWorkingWeight(slug: string, location: Location): number | null {
  const all = readWorkingWeights();
  const entry = all[slug];
  if (!entry) return null;
  const value = entry[location];
  return typeof value === 'number' ? value : null;
}

export function setWorkingWeight(
  slug: string,
  location: Location,
  kg: number
): void {
  const storage = getStorage();
  if (!storage) return;
  if (!Number.isFinite(kg)) return;
  const all = readWorkingWeights();
  const entry = all[slug] ?? {};
  entry[location] = kg;
  all[slug] = entry;
  try {
    storage.setItem(WORKING_WEIGHTS_KEY, JSON.stringify(all));
  } catch {
    // ignore
  }
}
