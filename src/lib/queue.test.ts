import { describe, expect, it } from 'vitest';
import { exercisesFor } from '@/data/session';
import {
  buildInitialQueue,
  insertAtEndOfBlock,
  moveAfterNext,
  remove,
  reorderWithinBlock,
  shuffleBlock,
} from '@/lib/queue';

// 5 strength + 5 mobility is a load-bearing design fact, not a magic number.
// If either count changes, the session shape itself has been redesigned.
const STRENGTH_COUNT = 5;
const MOBILITY_COUNT = 5;

describe('queue', () => {
  it('buildInitialQueue places all strength then all mobility', () => {
    const queue = buildInitialQueue('gym');
    const strength = exercisesFor('gym', 'strength');
    const mobility = exercisesFor('gym', 'mobility');
    expect(queue).toHaveLength(STRENGTH_COUNT + MOBILITY_COUNT);
    for (let index = 0; index < STRENGTH_COUNT; index++) {
      expect(queue[index]!.block).toBe('strength');
      expect(queue[index]!.slug).toBe(strength[index]!.slug);
    }
    for (let index = 0; index < MOBILITY_COUNT; index++) {
      expect(queue[STRENGTH_COUNT + index]!.block).toBe('mobility');
      expect(queue[STRENGTH_COUNT + index]!.slug).toBe(mobility[index]!.slug);
    }
  });

  it('buildInitialQueue("home") returns the home variants', () => {
    const queue = buildInitialQueue('home');
    const home = exercisesFor('home', 'strength');
    expect(queue).toHaveLength(STRENGTH_COUNT + MOBILITY_COUNT);
    for (let index = 0; index < STRENGTH_COUNT; index++) {
      expect(queue[index]!.slug).toBe(home[index]!.slug);
    }
  });

  it('remove drops by slug', () => {
    const queue = buildInitialQueue('gym');
    const trimmed = remove(queue, 'pull-up');
    expect(trimmed.find((entry) => entry.slug === 'pull-up')).toBeUndefined();
    expect(trimmed).toHaveLength(queue.length - 1);
  });

  it('reorderWithinBlock moves within the same block only', () => {
    const queue = buildInitialQueue('gym');
    const reordered = reorderWithinBlock(queue, 0, 2);
    expect(reordered[0]!.slug).toBe(queue[1]!.slug);
    expect(reordered[1]!.slug).toBe(queue[2]!.slug);
    expect(reordered[2]!.slug).toBe(queue[0]!.slug);
  });

  it('reorderWithinBlock refuses cross-block moves', () => {
    const queue = buildInitialQueue('gym');
    const firstMobilityIndex = STRENGTH_COUNT;
    const unchanged = reorderWithinBlock(queue, 0, firstMobilityIndex);
    expect(unchanged).toEqual(queue);
  });

  it('shuffleBlock preserves block boundaries', () => {
    const queue = buildInitialQueue('gym');
    const strength = exercisesFor('gym', 'strength');
    const seededRandom = mulberry32(42);
    const shuffled = shuffleBlock(queue, 'strength', seededRandom);
    for (let index = 0; index < STRENGTH_COUNT; index++) {
      expect(shuffled[index]!.block).toBe('strength');
    }
    for (let index = STRENGTH_COUNT; index < queue.length; index++) {
      expect(shuffled[index]!.block).toBe('mobility');
    }
    const shuffledStrengthSlugs = shuffled
      .slice(0, STRENGTH_COUNT)
      .map((entry) => entry.slug)
      .sort();
    const originalStrengthSlugs = strength
      .map((exercise) => exercise.slug)
      .sort();
    expect(shuffledStrengthSlugs).toEqual(originalStrengthSlugs);
  });

  it('moveAfterNext moves index to index+1 position', () => {
    const queue = buildInitialQueue('gym');
    const reordered = moveAfterNext(queue, 0);
    expect(reordered[0]!.slug).toBe(queue[1]!.slug);
    expect(reordered[1]!.slug).toBe(queue[0]!.slug);
    expect(reordered[2]!.slug).toBe(queue[2]!.slug);
  });

  it('insertAtEndOfBlock returns a slug to the tail of its own block', () => {
    const queue = buildInitialQueue('gym');
    const trimmed = remove(queue, 'goblet-squat');
    const restored = insertAtEndOfBlock(trimmed, 'goblet-squat', 'strength');
    // It should appear at the tail of the strength block — index 4 — and the
    // mobility block should still start at index 5.
    expect(restored[STRENGTH_COUNT - 1]!.slug).toBe('goblet-squat');
    expect(restored[STRENGTH_COUNT]!.block).toBe('mobility');
  });

  it('insertAtEndOfBlock is a no-op when the slug is already present', () => {
    const queue = buildInitialQueue('gym');
    const unchanged = insertAtEndOfBlock(queue, 'goblet-squat', 'strength');
    expect(unchanged).toEqual(queue);
  });

  it('insertAtEndOfBlock restores order when the block is currently empty', () => {
    const queue = buildInitialQueue('gym');
    let stripped = queue;
    for (const entry of queue.filter((entry) => entry.block === 'strength')) {
      stripped = remove(stripped, entry.slug);
    }
    const restored = insertAtEndOfBlock(stripped, 'goblet-squat', 'strength');
    expect(restored[0]!.slug).toBe('goblet-squat');
    expect(restored[0]!.block).toBe('strength');
    expect(restored[1]!.block).toBe('mobility');
  });

  it('moveAfterNext is a no-op on the last index', () => {
    const queue = buildInitialQueue('gym');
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
    scrambled ^=
      scrambled + Math.imul(scrambled ^ (scrambled >>> 7), scrambled | 61);
    return ((scrambled ^ (scrambled >>> 14)) >>> 0) / 4294967296;
  };
}
