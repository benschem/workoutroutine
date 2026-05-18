import type { Location } from '@/data/session';

export type Outcome = 'progress' | 'hold' | 'deload-suggested';

export type Prescription = { weightKg?: number; reps: number };
export type Actual = { weightKg?: number; reps?: number };

// `recentOutcomes` is ordered most-recent first. Only the head is consulted.
export function evaluate(
  _slug: string,
  _location: Location,
  prescription: Prescription,
  actual: Actual,
  recentOutcomes: Outcome[],
): Outcome {
  const reps = actual.reps ?? prescription.reps;
  const weight = actual.weightKg ?? prescription.weightKg ?? 0;
  const prescribedWeight = prescription.weightKg ?? 0;
  const hit = reps >= prescription.reps && weight >= prescribedWeight;
  if (hit) return 'progress';
  const prev = recentOutcomes[0];
  if (prev === 'hold' || prev === 'deload-suggested') return 'deload-suggested';
  return 'hold';
}

export function roundToIncrement(value: number, increment: number): number {
  if (!Number.isFinite(value)) return value;
  if (!Number.isFinite(increment) || increment <= 0) return value;
  const stepped = Math.round(value / increment) * increment;
  // Float cleanup so 17.5 doesn't surface as 17.500000000000004
  return Math.round(stepped * 1000) / 1000;
}

export function deloadWeight(current: number, increment: number): number {
  return roundToIncrement(current * 0.9, increment);
}
