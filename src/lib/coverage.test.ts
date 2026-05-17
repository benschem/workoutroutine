import { describe, expect, it } from 'vitest';
import { mobilitySlots, strengthSlots } from '@/data/session';
import {
  buildInitialQueue,
  remove,
  reorderWithinBlock,
} from '@/lib/queue';
import { computeCoverage } from '@/lib/coverage';

describe('coverage', () => {
  it('flags every slot covered on the initial queue', () => {
    const coverage = computeCoverage(buildInitialQueue('gym'), 'gym');
    expect(coverage).toHaveLength(strengthSlots.length + mobilitySlots.length);
    for (const entry of coverage) {
      expect(entry.covered).toBe(true);
    }
  });

  it('returns canonical order for an unedited initial queue', () => {
    const coverage = computeCoverage(buildInitialQueue('gym'), 'gym');
    const expectedPatterns = [
      ...strengthSlots.map((slot) => slot.pattern),
      ...mobilitySlots.map((slot) => slot.pattern),
    ];
    expect(coverage.map((entry) => entry.pattern)).toEqual(expectedPatterns);
  });

  it('follows queue order for covered patterns within each block', () => {
    // Swap positions 0 and 2 inside the strength block.
    const queue = reorderWithinBlock(buildInitialQueue('gym'), 0, 2);
    const coverage = computeCoverage(queue, 'gym');
    const strengthCoveragePatterns = coverage
      .filter((entry) => entry.block === 'strength')
      .map((entry) => entry.pattern);
    const queueStrengthPatterns = queue
      .filter((entry) => entry.block === 'strength')
      .map((entry) => strengthSlots.find((slot) => slot.variants.gym.slug === entry.slug)!.pattern);
    expect(strengthCoveragePatterns).toEqual(queueStrengthPatterns);
  });

  it('drops uncovered patterns to the tail of their block', () => {
    const queue = remove(buildInitialQueue('gym'), 'pull-up');
    const coverage = computeCoverage(queue, 'gym');
    const strengthPatterns = coverage
      .filter((entry) => entry.block === 'strength')
      .map((entry) => ({ pattern: entry.pattern, covered: entry.covered }));
    // 4 covered patterns first, then the uncovered 'pull' at the tail.
    expect(strengthPatterns.slice(0, 4).every((entry) => entry.covered)).toBe(true);
    expect(strengthPatterns[4]).toEqual({ pattern: 'pull', covered: false });
  });

  it('keys coverage off the active location variant, not the catalogue', () => {
    // Home queue contains 'push-up'; from a gym point of view that slug isn't
    // a gym variant — gym coverage for horizontal push should be uncovered.
    const homeQueue = buildInitialQueue('home');
    const gymCoverage = computeCoverage(homeQueue, 'gym');
    const horizontalPush = gymCoverage.find(
      (entry) => entry.pattern === 'horizontal push'
    );
    expect(horizontalPush?.covered).toBe(false);

    const homeCoverage = computeCoverage(homeQueue, 'home');
    expect(
      homeCoverage.find((entry) => entry.pattern === 'horizontal push')?.covered
    ).toBe(true);
  });
});
