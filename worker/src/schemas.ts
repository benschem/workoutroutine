import { z } from 'zod';

const locationSchema = z.enum(['gym', 'home']);
const outcomeSchema = z.enum(['progress', 'hold', 'deload-suggested']);

const intMsSchema = z.number().int().nonnegative();

export const sessionEntrySchema = z.object({
  slug: z.string().min(1),
  weightKg: z.number().nonnegative().optional(),
  reps: z.number().int().nonnegative(),
  setsCompleted: z.number().int().nonnegative().optional(),
});

export const sessionSchema = z.object({
  at: intMsSchema,
  location: locationSchema,
  completedCount: z.number().int().nonnegative(),
  removedCount: z.number().int().nonnegative(),
  entries: z.array(sessionEntrySchema).default([]),
});
export type SessionInput = z.infer<typeof sessionSchema>;

export const outcomeBodySchema = z.object({
  slug: z.string().min(1),
  location: locationSchema,
  outcome: outcomeSchema,
  at: intMsSchema,
});
export type OutcomeInput = z.infer<typeof outcomeBodySchema>;

export const workingWeightBodySchema = z.object({
  kg: z.number().nonnegative(),
});

export const workingWeightParamsSchema = z.object({
  slug: z.string().min(1),
  location: locationSchema,
});

export const metaPatchSchema = z
  .object({
    lastWorkedOutAt: intMsSchema.optional(),
    lastLocation: locationSchema.optional(),
  })
  .refine(
    (v) => v.lastWorkedOutAt !== undefined || v.lastLocation !== undefined,
    { message: 'at least one of lastWorkedOutAt or lastLocation is required' }
  );
export type MetaPatchInput = z.infer<typeof metaPatchSchema>;

export const deleteSessionParamsSchema = z.object({
  at: z.coerce.number().int().nonnegative(),
});
