export type Pattern =
  | 'squat'
  | 'hinge'
  | 'horizontal push'
  | 'vertical push'
  | 'pull'
  | 'deep squat position'
  | 'end-range overhead'
  | 'hip hinge length'
  | 'spinal segmentation'
  | 'single-leg stability';

export type Block = 'strength' | 'mobility';

export type Exercise = {
  slug: string;
  name: string;
  block: Block;
  pattern: Pattern;
  sets: number;
  workSeconds: number;
  restSeconds: number;
  reps?: number;
  description: string;
  tips: string[];
  thingsToAvoid: string[];
  photo?: string;
  gif?: string;
};

export type Session = {
  strength: Exercise[];
  mobility: Exercise[];
  restBetweenExercisesSeconds: { strength: number; mobility: number };
  getReadySeconds: number;
};

const STRENGTH_DEFAULTS = { sets: 3, workSeconds: 30, restSeconds: 90, reps: 8 } as const;
const MOBILITY_DEFAULTS = { sets: 2, workSeconds: 30, restSeconds: 15 } as const;

export const strength: Exercise[] = [
  {
    slug: 'goblet-squat',
    name: 'Goblet squat',
    block: 'strength',
    pattern: 'squat',
    ...STRENGTH_DEFAULTS,
    description: 'TODO: describe the goblet squat — hold a dumbbell at chest, sit down between the hips.',
    tips: ['TODO: tip — knees track over toes', 'TODO: tip — chest tall'],
    thingsToAvoid: ['TODO: avoid — knees collapsing inward'],
  },
  {
    slug: 'romanian-deadlift',
    name: 'Romanian deadlift',
    block: 'strength',
    pattern: 'hinge',
    ...STRENGTH_DEFAULTS,
    description: 'TODO: describe the dumbbell Romanian deadlift — hinge from the hips, soft knees, neutral spine.',
    tips: ['TODO: tip — push hips back, not down', 'TODO: tip — bar/dumbbells stay close to legs'],
    thingsToAvoid: ['TODO: avoid — rounding the lower back'],
  },
  {
    slug: 'dumbbell-bench-press',
    name: 'Dumbbell bench press',
    block: 'strength',
    pattern: 'horizontal push',
    ...STRENGTH_DEFAULTS,
    description: 'TODO: describe the flat dumbbell bench press.',
    tips: ['TODO: tip — feet planted', 'TODO: tip — control on the way down'],
    thingsToAvoid: ['TODO: avoid — flaring elbows past 75 degrees'],
  },
  {
    slug: 'lat-pulldown',
    name: 'Lat pulldown',
    block: 'strength',
    pattern: 'pull',
    ...STRENGTH_DEFAULTS,
    description: 'TODO: describe the lat pulldown (or assisted pull-up if available).',
    tips: ['TODO: tip — lead with elbows', 'TODO: tip — slight backward lean'],
    thingsToAvoid: ['TODO: avoid — using momentum'],
  },
  {
    slug: 'dumbbell-shoulder-press',
    name: 'Dumbbell shoulder press',
    block: 'strength',
    pattern: 'vertical push',
    ...STRENGTH_DEFAULTS,
    description: 'TODO: describe the seated dumbbell shoulder press.',
    tips: ['TODO: tip — ribs down', 'TODO: tip — full lockout overhead'],
    thingsToAvoid: ['TODO: avoid — overarching the lower back'],
  },
];

export const mobility: Exercise[] = [
  {
    slug: 'deep-squat-hold',
    name: 'Deep squat hold',
    block: 'mobility',
    pattern: 'deep squat position',
    ...MOBILITY_DEFAULTS,
    description: 'TODO: describe the deep squat hold — sit at the bottom of a squat, heels down.',
    tips: ['TODO: tip — pry knees open with elbows', 'TODO: tip — breathe into the back'],
    thingsToAvoid: ['TODO: avoid — heels lifting'],
  },
  {
    slug: 'cossack-squat',
    name: 'Cossack squat',
    block: 'mobility',
    pattern: 'single-leg stability',
    ...MOBILITY_DEFAULTS,
    description: 'TODO: describe the cossack squat — wide stance, shift slowly side to side. Alternate sides throughout the 30s.',
    tips: ['TODO: tip — keep the extended leg straight', 'TODO: tip — heel of the bent leg stays down'],
    thingsToAvoid: ['TODO: avoid — rushing through reps'],
  },
  {
    slug: 'pancake-stretch',
    name: 'Pancake stretch',
    block: 'mobility',
    pattern: 'hip hinge length',
    ...MOBILITY_DEFAULTS,
    description: 'TODO: describe the seated pancake — legs wide, hinge forward from the hips.',
    tips: ['TODO: tip — sit on a folded mat if hips are tight', 'TODO: tip — lead with the chest'],
    thingsToAvoid: ['TODO: avoid — rounding from the upper back instead of hinging'],
  },
  {
    slug: 'dead-hang',
    name: 'Dead hang',
    block: 'mobility',
    pattern: 'end-range overhead',
    ...MOBILITY_DEFAULTS,
    description: 'TODO: describe the dead hang — passive hang from a pull-up bar, full grip.',
    tips: ['TODO: tip — relax the shoulders', 'TODO: tip — breathe slowly'],
    thingsToAvoid: ['TODO: avoid — shrugging up to the ears'],
  },
  {
    slug: 'wall-handstand',
    name: 'Wall handstand',
    block: 'mobility',
    pattern: 'spinal segmentation',
    ...MOBILITY_DEFAULTS,
    description: 'TODO: describe the wall-supported handstand hold — chest to wall preferred.',
    tips: ['TODO: tip — push the floor away', 'TODO: tip — squeeze ribs to hips'],
    thingsToAvoid: ['TODO: avoid — letting the lower back sag'],
  },
];

export const session: Session = {
  strength,
  mobility,
  restBetweenExercisesSeconds: { strength: 90, mobility: 15 },
  getReadySeconds: 5,
};

export const allExercises: Exercise[] = [...strength, ...mobility];

export const exerciseBySlug: Record<string, Exercise> = Object.fromEntries(
  allExercises.map((exercise) => [exercise.slug, exercise])
);
