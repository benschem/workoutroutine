import { describe, expect, it } from 'vitest';
import { mobility, strength } from '@/data/session';
import {
  buildInitialQueue,
  moveAfterNext,
  remove,
  reorderWithinBlock,
  shuffleBlock,
} from '@/lib/queue';

describe('queue', () => {
  it('buildInitialQueue places all strength then all mobility', () => {
    const queue = buildInitialQueue(strength, mobility);
    expect(queue).toHaveLength(strength.length + mobility.length);
    for (let index = 0; index < strength.length; index++) {
      expect(queue[index]!.block).toBe('strength');
      expect(queue[index]!.slug).toBe(strength[index]!.slug);
    }
    for (let index = 0; index < mobility.length; index++) {
      expect(queue[strength.length + index]!.block).toBe('mobility');
      expect(queue[strength.length + index]!.slug).toBe(mobility[index]!.slug);
    }
  });

  it('remove drops by slug', () => {
    const queue = buildInitialQueue(strength, mobility);
    const trimmed = remove(queue, 'lat-pulldown');
    expect(trimmed.find((entry) => entry.slug === 'lat-pulldown')).toBeUndefined();
    expect(trimmed).toHaveLength(queue.length - 1);
  });

  it('reorderWithinBlock moves within the same block only', () => {
    const queue = buildInitialQueue(strength, mobility);
    const reordered = reorderWithinBlock(queue, 0, 2);
    expect(reordered[0]!.slug).toBe(queue[1]!.slug);
    expect(reordered[1]!.slug).toBe(queue[2]!.slug);
    expect(reordered[2]!.slug).toBe(queue[0]!.slug);
  });

  it('reorderWithinBlock refuses cross-block moves', () => {
    const queue = buildInitialQueue(strength, mobility);
    const firstMobilityIndex = strength.length;
    const unchanged = reorderWithinBlock(queue, 0, firstMobilityIndex);
    expect(unchanged).toEqual(queue);
  });

  it('shuffleBlock preserves block boundaries', () => {
    const queue = buildInitialQueue(strength, mobility);
    const seededRandom = mulberry32(42);
    const shuffled = shuffleBlock(queue, 'strength', seededRandom);
    for (let index = 0; index < strength.length; index++) {
      expect(shuffled[index]!.block).toBe('strength');
    }
    for (let index = strength.length; index < queue.length; index++) {
      expect(shuffled[index]!.block).toBe('mobility');
    }
    const shuffledStrengthSlugs = shuffled
      .slice(0, strength.length)
      .map((entry) => entry.slug)
      .sort();
    const originalStrengthSlugs = strength.map((exercise) => exercise.slug).sort();
    expect(shuffledStrengthSlugs).toEqual(originalStrengthSlugs);
  });

  it('moveAfterNext moves index to index+1 position', () => {
    const queue = buildInitialQueue(strength, mobility);
    const reordered = moveAfterNext(queue, 0);
    expect(reordered[0]!.slug).toBe(queue[1]!.slug);
    expect(reordered[1]!.slug).toBe(queue[0]!.slug);
    expect(reordered[2]!.slug).toBe(queue[2]!.slug);
  });

  it('moveAfterNext is a no-op on the last index', () => {
    const queue = buildInitialQueue(strength, mobility);
    const unchanged = moveAfterNext(queue, queue.length - 1);
    expect(unchanged).toEqual(queue);
  });
});

function mulberry32(seed: number) {
  let internalState = seed >>> 0;
  return () => {
    internalState = (internalState + 0x6d2b79f5) >>> 0;
    let scrambled = internalState;
    scrambled = Math.imul(scrambled ^ (scrambled >>> 15), scrambled | 1);
    scrambled ^= scrambled + Math.imul(scrambled ^ (scrambled >>> 7), scrambled | 61);
    return ((scrambled ^ (scrambled >>> 14)) >>> 0) / 4294967296;
  };
}
