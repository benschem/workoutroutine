const LAST_WORKED_OUT_KEY = 'gym:lastWorkedOutAt';
const MS_PER_DAY = 24 * 60 * 60 * 1000;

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
