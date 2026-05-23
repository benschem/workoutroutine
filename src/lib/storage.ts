import type { Location } from '@/data/session';
import type { Outcome } from '@/lib/progression';
import * as sync from '@/lib/sync';

const LAST_WORKED_OUT_KEY = 'gym:lastWorkedOutAt';
const LAST_LOCATION_KEY = 'gym:lastLocation';
const SESSION_HISTORY_KEY = 'gym:sessionHistory';
const WORKING_WEIGHTS_KEY = 'gym:workingWeights';
const EXERCISE_OUTCOMES_KEY = 'gym:exerciseOutcomes';
const SESSION_HISTORY_CAP = 500;
const OUTCOMES_PER_SLUG_CAP = 10;
const MS_PER_DAY = 24 * 60 * 60 * 1000;

type WorkingWeightEntry = { gym?: number; home?: number };

export type StoredOutcome = {
  location: Location;
  outcome: Outcome;
  at: number;
};

export type SessionEntry = {
  slug: string;
  weightKg?: number;
  reps: number;
  // Set when the exercise was ended before all prescribed sets finished.
  // Omitted on full completion (consumers can compare to the exercise's
  // current prescribed sets to detect partials).
  setsCompleted?: number;
};

export type SessionRecord = {
  at: number;
  location: Location;
  completedCount: number;
  removedCount: number;
  entries?: SessionEntry[];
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
    sync.pushMeta({ lastWorkedOutAt: nowMs });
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
    sync.pushMeta({ lastLocation: location });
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
    const out: SessionRecord[] = [];
    for (const r of parsed) {
      if (
        r == null ||
        typeof r !== 'object' ||
        typeof r.at !== 'number' ||
        (r.location !== 'gym' && r.location !== 'home') ||
        typeof r.completedCount !== 'number' ||
        typeof r.removedCount !== 'number'
      ) {
        continue;
      }
      const rec: SessionRecord = {
        at: r.at,
        location: r.location,
        completedCount: r.completedCount,
        removedCount: r.removedCount,
      };
      if (Array.isArray(r.entries)) {
        const entries: SessionEntry[] = [];
        for (const e of r.entries) {
          if (
            e != null &&
            typeof e === 'object' &&
            typeof e.slug === 'string' &&
            typeof e.reps === 'number' &&
            (e.weightKg === undefined ||
              (typeof e.weightKg === 'number' && Number.isFinite(e.weightKg)))
          ) {
            const entry: SessionEntry = { slug: e.slug, reps: e.reps };
            if (typeof e.weightKg === 'number') entry.weightKg = e.weightKg;
            if (
              typeof e.setsCompleted === 'number' &&
              Number.isFinite(e.setsCompleted) &&
              e.setsCompleted >= 0
            ) {
              entry.setsCompleted = e.setsCompleted;
            }
            entries.push(entry);
          }
        }
        rec.entries = entries;
      }
      out.push(rec);
    }
    return out;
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
    sync.pushSession(record);
  } catch {
    // ignore
  }
}

export function deleteSessionRecord(at: number): void {
  const storage = getStorage();
  if (!storage) return;
  const history = getSessionHistory();
  const filtered = history.filter((r) => r.at !== at);
  if (filtered.length === history.length) return;
  try {
    storage.setItem(SESSION_HISTORY_KEY, JSON.stringify(filtered));
    sync.pushDeleteSession(at);
  } catch {
    // ignore
  }
}

export function restoreSessionRecord(record: SessionRecord): void {
  const storage = getStorage();
  if (!storage) return;
  const history = getSessionHistory();
  // Insert in chronological order — rendering relies on push-in-order.
  let i = history.length;
  while (i > 0 && history[i - 1]!.at > record.at) i--;
  history.splice(i, 0, record);
  try {
    storage.setItem(SESSION_HISTORY_KEY, JSON.stringify(history));
    sync.pushSession(record);
  } catch {
    // ignore
  }
}

export function sessionsInLastNDays(
  n: number,
  nowMs: number = Date.now(),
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
    if (parsed == null || typeof parsed !== 'object' || Array.isArray(parsed))
      return {};
    const out: Record<string, WorkingWeightEntry> = {};
    for (const [slug, value] of Object.entries(parsed)) {
      if (value == null || typeof value !== 'object') continue;
      const entry: WorkingWeightEntry = {};
      const v = value as { gym?: unknown; home?: unknown };
      if (typeof v.gym === 'number' && Number.isFinite(v.gym))
        entry.gym = v.gym;
      if (typeof v.home === 'number' && Number.isFinite(v.home))
        entry.home = v.home;
      out[slug] = entry;
    }
    return out;
  } catch {
    return {};
  }
}

export function getWorkingWeight(
  slug: string,
  location: Location,
): number | null {
  const all = readWorkingWeights();
  const entry = all[slug];
  if (!entry) return null;
  const value = entry[location];
  return typeof value === 'number' ? value : null;
}

export function setWorkingWeight(
  slug: string,
  location: Location,
  kg: number,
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
    sync.pushWorkingWeight(slug, location, kg);
  } catch {
    // ignore
  }
}

function readExerciseOutcomes(): Record<string, StoredOutcome[]> {
  const storage = getStorage();
  if (!storage) return {};
  const stored = storage.getItem(EXERCISE_OUTCOMES_KEY);
  if (!stored) return {};
  try {
    const parsed = JSON.parse(stored);
    if (parsed == null || typeof parsed !== 'object' || Array.isArray(parsed))
      return {};
    const out: Record<string, StoredOutcome[]> = {};
    for (const [slug, list] of Object.entries(parsed)) {
      if (!Array.isArray(list)) continue;
      const filtered = list.filter(
        (r): r is StoredOutcome =>
          r != null &&
          typeof r === 'object' &&
          (r.location === 'gym' || r.location === 'home') &&
          (r.outcome === 'progress' ||
            r.outcome === 'hold' ||
            r.outcome === 'deload-suggested') &&
          typeof r.at === 'number',
      );
      if (filtered.length > 0) out[slug] = filtered;
    }
    return out;
  } catch {
    return {};
  }
}

export function appendOutcome(
  slug: string,
  location: Location,
  outcome: Outcome,
  at: number = Date.now(),
): void {
  const storage = getStorage();
  if (!storage) return;
  const all = readExerciseOutcomes();
  const list = all[slug] ?? [];
  list.push({ location, outcome, at });
  const trimmed =
    list.length > OUTCOMES_PER_SLUG_CAP
      ? list.slice(list.length - OUTCOMES_PER_SLUG_CAP)
      : list;
  all[slug] = trimmed;
  try {
    storage.setItem(EXERCISE_OUTCOMES_KEY, JSON.stringify(all));
    sync.pushOutcome(slug, location, outcome, at);
  } catch {
    // ignore
  }
}

// Most recent first, filtered to the requested location.
export function getRecentOutcomes(
  slug: string,
  location: Location,
  limit: number = OUTCOMES_PER_SLUG_CAP,
): StoredOutcome[] {
  const all = readExerciseOutcomes();
  const list = all[slug] ?? [];
  const filtered = list.filter((r) => r.location === location);
  filtered.reverse();
  return filtered.slice(0, limit);
}
