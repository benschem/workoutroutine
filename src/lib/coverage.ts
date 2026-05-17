import {
  mobilitySlots,
  strengthSlots,
  type Block,
  type Location,
  type Pattern,
} from '@/data/session';
import type { QueueEntry } from '@/lib/queue';

export type PatternCoverage = {
  pattern: Pattern;
  block: Block;
  covered: boolean;
};

// Coverage order mirrors the queue: covered patterns appear in the order their
// exercises are scheduled (strength block, then mobility block, each in their
// own queue order), with uncovered patterns appended at the tail of their own
// block in canonical slot order. Pattern identity is keyed off the active
// location's variant slug — removing 'pull-up' under gym un-covers 'pull'.
export function computeCoverage(
  queue: QueueEntry[],
  location: Location
): PatternCoverage[] {
  const result: PatternCoverage[] = [];
  for (const block of ['strength', 'mobility'] as const) {
    const slots = block === 'strength' ? strengthSlots : mobilitySlots;
    const slotByVariantSlug = new Map(
      slots.map((slot) => [slot.variants[location].slug, slot])
    );
    const usedPatterns = new Set<Pattern>();
    for (const entry of queue) {
      if (entry.block !== block) continue;
      const slot = slotByVariantSlug.get(entry.slug);
      if (!slot) continue;
      result.push({ pattern: slot.pattern, block, covered: true });
      usedPatterns.add(slot.pattern);
    }
    for (const slot of slots) {
      if (usedPatterns.has(slot.pattern)) continue;
      result.push({ pattern: slot.pattern, block, covered: false });
    }
  }
  return result;
}
