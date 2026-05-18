import { describe, expect, it } from 'vitest';
import {
  allExercises,
  exerciseBySlug,
  exercisesFor,
  mobilitySlots,
  strengthSlots,
  type Pattern,
} from '@/data/session';

const ALL_PATTERNS: Pattern[] = [
  'squat',
  'hinge',
  'horizontal push',
  'vertical push',
  'pull',
  'deep squat position',
  'end-range overhead',
  'hip hinge length',
  'spinal segmentation',
  'single-leg stability',
];

describe('session data', () => {
  it('exposes 5 strength slots and 5 mobility slots', () => {
    expect(strengthSlots).toHaveLength(5);
    expect(mobilitySlots).toHaveLength(5);
  });

  it('covers every Pattern exactly once across all slots', () => {
    const seen = new Set<Pattern>();
    for (const slot of [...strengthSlots, ...mobilitySlots]) {
      expect(seen.has(slot.pattern)).toBe(false);
      seen.add(slot.pattern);
    }
    for (const pattern of ALL_PATTERNS) {
      expect(seen.has(pattern)).toBe(true);
    }
  });

  it('every slot defines both gym and home variants', () => {
    for (const slot of [...strengthSlots, ...mobilitySlots]) {
      expect(slot.variants.gym).toBeDefined();
      expect(slot.variants.home).toBeDefined();
    }
  });

  it('every variant lives in the block its slot declares', () => {
    for (const slot of [...strengthSlots, ...mobilitySlots]) {
      expect(slot.variants.gym.block).toBe(slot.block);
      expect(slot.variants.home.block).toBe(slot.block);
    }
  });

  it('every variant carries the pattern its slot declares', () => {
    for (const slot of [...strengthSlots, ...mobilitySlots]) {
      expect(slot.variants.gym.pattern).toBe(slot.pattern);
      expect(slot.variants.home.pattern).toBe(slot.pattern);
    }
  });

  it('all slugs in allExercises are unique', () => {
    const slugs = allExercises.map((exercise) => exercise.slug);
    expect(new Set(slugs).size).toBe(slugs.length);
  });

  it('exerciseBySlug round-trips every exercise', () => {
    for (const exercise of allExercises) {
      expect(exerciseBySlug[exercise.slug]).toBe(exercise);
    }
  });

  it('shared mobility slots reference the same Exercise object for gym and home', () => {
    const sharedPatterns: Pattern[] = [
      'deep squat position',
      'single-leg stability',
      'hip hinge length',
      'spinal segmentation',
    ];
    for (const pattern of sharedPatterns) {
      const slot = mobilitySlots.find((s) => s.pattern === pattern)!;
      expect(slot.variants.gym).toBe(slot.variants.home);
    }
  });

  it('end-range overhead is the only mobility slot with distinct gym/home variants', () => {
    const distinct = mobilitySlots.filter(
      (slot) => slot.variants.gym !== slot.variants.home,
    );
    expect(distinct).toHaveLength(1);
    expect(distinct[0]!.pattern).toBe('end-range overhead');
  });

  it('strength slots all have distinct gym and home variants', () => {
    for (const slot of strengthSlots) {
      expect(slot.variants.gym).not.toBe(slot.variants.home);
      expect(slot.variants.gym.slug).not.toBe(slot.variants.home.slug);
    }
  });

  it('allExercises has exactly 16 entries (10 strength + 6 mobility, deduped by reference)', () => {
    expect(allExercises).toHaveLength(16);
  });

  it('exercisesFor returns 5 exercises in declared slot order', () => {
    const gymStrength = exercisesFor('gym', 'strength');
    expect(gymStrength).toHaveLength(5);
    expect(gymStrength[0]!.slug).toBe(strengthSlots[0]!.variants.gym.slug);
    const homeMobility = exercisesFor('home', 'mobility');
    expect(homeMobility).toHaveLength(5);
    expect(homeMobility[3]!.slug).toBe('supine-floor-reach');
  });
});
