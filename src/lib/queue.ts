import {
  exerciseBySlug,
  exercisesFor,
  session,
  type Block,
  type Location,
} from '@/data/session';

export type QueueEntry = { slug: string; block: Block };

// Whole-session wall-clock estimate. Mirrors the timer state machine:
// each exercise contributes sets * work + (sets-1) * restBetweenSets, plus
// restBetweenExercises[upcoming.block] for each transition, plus getReady.
export function estimateSessionDurationMinutes(queue: QueueEntry[]): number {
  if (queue.length === 0) return 0;
  let totalSec = session.getReadySeconds;
  for (let index = 0; index < queue.length; index++) {
    const ex = exerciseBySlug[queue[index]!.slug]!;
    totalSec += ex.sets * ex.workSeconds;
    totalSec += (ex.sets - 1) * ex.restSeconds;
    if (index < queue.length - 1) {
      const nextEx = exerciseBySlug[queue[index + 1]!.slug]!;
      totalSec += session.restBetweenExercisesSeconds[nextEx.block];
    }
  }
  return Math.round(totalSec / 60);
}

export function buildInitialQueue(location: Location): QueueEntry[] {
  return [
    ...exercisesFor(location, 'strength').map((exercise) => ({
      slug: exercise.slug,
      block: 'strength' as const,
    })),
    ...exercisesFor(location, 'mobility').map((exercise) => ({
      slug: exercise.slug,
      block: 'mobility' as const,
    })),
  ];
}

function blockRange(queue: QueueEntry[], block: Block): [number, number] {
  let startIndex = -1;
  let endIndex = -1;
  for (let index = 0; index < queue.length; index++) {
    if (queue[index]!.block === block) {
      if (startIndex === -1) startIndex = index;
      endIndex = index;
    }
  }
  return [startIndex, endIndex];
}

export function remove(queue: QueueEntry[], slug: string): QueueEntry[] {
  return queue.filter((entry) => entry.slug !== slug);
}

export function shuffleBlock(
  queue: QueueEntry[],
  block: Block,
  random: () => number = Math.random,
): QueueEntry[] {
  const [startIndex, endIndex] = blockRange(queue, block);
  if (startIndex === -1) return queue.slice();
  const blockEntries = queue.slice(startIndex, endIndex + 1);
  for (let position = blockEntries.length - 1; position > 0; position--) {
    const swapIndex = Math.floor(random() * (position + 1));
    [blockEntries[position], blockEntries[swapIndex]] = [
      blockEntries[swapIndex]!,
      blockEntries[position]!,
    ];
  }
  return [
    ...queue.slice(0, startIndex),
    ...blockEntries,
    ...queue.slice(endIndex + 1),
  ];
}

export function reorderWithinBlock(
  queue: QueueEntry[],
  fromIndex: number,
  toIndex: number,
): QueueEntry[] {
  if (fromIndex === toIndex) return queue.slice();
  if (fromIndex < 0 || fromIndex >= queue.length) return queue.slice();
  if (toIndex < 0 || toIndex >= queue.length) return queue.slice();
  if (queue[fromIndex]!.block !== queue[toIndex]!.block) return queue.slice();
  const reordered = queue.slice();
  const [movedEntry] = reordered.splice(fromIndex, 1);
  reordered.splice(toIndex, 0, movedEntry!);
  return reordered;
}

// Restore a previously-removed slug to the end of its block, preserving the
// strength-before-mobility invariant when its block is currently empty.
export function insertAtEndOfBlock(
  queue: QueueEntry[],
  slug: string,
  block: Block,
): QueueEntry[] {
  if (queue.some((entry) => entry.slug === slug)) return queue.slice();
  const entry: QueueEntry = { slug, block };
  let lastBlockIndex = -1;
  for (let index = 0; index < queue.length; index++) {
    if (queue[index]!.block === block) lastBlockIndex = index;
  }
  if (lastBlockIndex === -1) {
    return block === 'strength' ? [entry, ...queue] : [...queue, entry];
  }
  return [
    ...queue.slice(0, lastBlockIndex + 1),
    entry,
    ...queue.slice(lastBlockIndex + 1),
  ];
}

export function moveAfterNext(
  queue: QueueEntry[],
  index: number,
): QueueEntry[] {
  if (index < 0 || index >= queue.length - 1) return queue.slice();
  const reordered = queue.slice();
  const [movedEntry] = reordered.splice(index, 1);
  reordered.splice(index + 1, 0, movedEntry!);
  return reordered;
}
