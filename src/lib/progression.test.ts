import { describe, expect, it } from 'vitest';
import { deloadWeight, evaluate, roundToIncrement } from '@/lib/progression';

const SLUG = 'goblet-squat';

describe('evaluate', () => {
  it('hit at prescription → progress', () => {
    expect(
      evaluate(
        SLUG,
        'gym',
        { weightKg: 20, reps: 8 },
        { weightKg: 20, reps: 8 },
        [],
      ),
    ).toBe('progress');
  });

  it('exceeded prescription → progress', () => {
    expect(
      evaluate(
        SLUG,
        'gym',
        { weightKg: 20, reps: 8 },
        { weightKg: 22.5, reps: 10 },
        ['hold'],
      ),
    ).toBe('progress');
  });

  it('reps short → hold (no prior)', () => {
    expect(
      evaluate(
        SLUG,
        'gym',
        { weightKg: 20, reps: 8 },
        { weightKg: 20, reps: 6 },
        [],
      ),
    ).toBe('hold');
  });

  it('weight short → hold (no prior)', () => {
    expect(
      evaluate(
        SLUG,
        'gym',
        { weightKg: 20, reps: 8 },
        { weightKg: 17.5, reps: 8 },
        [],
      ),
    ).toBe('hold');
  });

  it('miss after prior hold → deload-suggested', () => {
    expect(
      evaluate(
        SLUG,
        'gym',
        { weightKg: 20, reps: 8 },
        { weightKg: 20, reps: 6 },
        ['hold'],
      ),
    ).toBe('deload-suggested');
  });

  it('miss after prior deload-suggested → deload-suggested', () => {
    expect(
      evaluate(
        SLUG,
        'gym',
        { weightKg: 20, reps: 8 },
        { weightKg: 20, reps: 6 },
        ['deload-suggested', 'hold'],
      ),
    ).toBe('deload-suggested');
  });

  it('miss after prior progress → hold (the streak resets)', () => {
    expect(
      evaluate(
        SLUG,
        'gym',
        { weightKg: 20, reps: 8 },
        { weightKg: 20, reps: 6 },
        ['progress'],
      ),
    ).toBe('hold');
  });

  it('bodyweight: hit reps → progress (no weight involved)', () => {
    expect(evaluate('push-up', 'home', { reps: 8 }, { reps: 8 }, [])).toBe(
      'progress',
    );
  });

  it('bodyweight: short reps → hold', () => {
    expect(evaluate('push-up', 'home', { reps: 8 }, { reps: 6 }, [])).toBe(
      'hold',
    );
  });

  it('default-prescription (no actual) → treated as hit', () => {
    expect(evaluate(SLUG, 'gym', { weightKg: 20, reps: 8 }, {}, [])).toBe(
      'progress',
    );
  });
});

describe('roundToIncrement', () => {
  it('rounds to nearest', () => {
    expect(roundToIncrement(18, 2.5)).toBe(17.5);
    expect(roundToIncrement(18.75, 2.5)).toBe(20);
    expect(roundToIncrement(9, 1)).toBe(9);
  });

  it('handles bad increments gracefully', () => {
    expect(roundToIncrement(20, 0)).toBe(20);
    expect(roundToIncrement(20, -1)).toBe(20);
  });
});

describe('deloadWeight', () => {
  it('20 kg × 2.5 increment → 17.5', () => {
    expect(deloadWeight(20, 2.5)).toBe(17.5);
  });

  it('30 kg × 2.5 increment → 27.5', () => {
    expect(deloadWeight(30, 2.5)).toBe(27.5);
  });

  it('15 kg × 2.5 increment → 12.5', () => {
    expect(deloadWeight(15, 2.5)).toBe(12.5);
  });

  it('10 kg × 1 increment → 9', () => {
    expect(deloadWeight(10, 1)).toBe(9);
  });
});
