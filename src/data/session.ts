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

export type Alternate = {
  name: string;
  note: string;
};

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
  alternates: Alternate[];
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
    description:
      'Hold one dumbbell vertically at the chest with the elbows tucked down. Feet just outside shoulder-width, toes slightly turned out. Sit down between the hips, knees tracking over toes, chest tall. Drive through the whole foot to stand. Holding the weight at the chest acts as a counterweight that makes depth easier than a back squat, which is the point: groove the pattern under manageable load.',
    tips: [
      "Knees track over toes. Let them spread, don't force them in or out.",
      'Dumbbell stays glued to the sternum the whole rep.',
      'Drive the whole foot through the floor to stand, not just the toes.',
    ],
    thingsToAvoid: [
      'Knees caving inward under load.',
      'Heels lifting at the bottom.',
      'Letting the dumbbell drift away from the chest.',
    ],
    alternates: [
      { name: 'Front squat', note: 'Barbell rack position. Demands an upright torso and reasonable wrist/shoulder mobility, but unlocks heavier loads.' },
      { name: 'Bulgarian split squat', note: 'Rear foot on a bench. Single-leg, so it ruthlessly exposes side imbalances.' },
      { name: 'Heels-elevated dumbbell squat', note: 'Small wedge or plates under the heels. Useful if ankle dorsiflexion is the limiter on depth.' },
    ],
    photo: '/photos/goblet-squat.jpg',
    gif: '/gifs/goblet-squat.gif',
  },
  {
    slug: 'romanian-deadlift',
    name: 'Romanian deadlift',
    block: 'strength',
    pattern: 'hinge',
    ...STRENGTH_DEFAULTS,
    description:
      'Stand holding a dumbbell in each hand at the front of the thighs, knees soft (not locked, not bent into a squat). Push the hips straight back, letting the dumbbells slide down the legs. Lower until you feel a strong stretch in the hamstrings, usually somewhere around mid-shin depending on length. Squeeze the glutes to stand back up. Shins stay nearly vertical the whole time. This is a hinge, not a squat.',
    tips: [
      'Push the hips back, not down. The chest comes forward as a counterweight.',
      'Dumbbells stay close to the legs the whole way down and back up.',
      'Stop when the hamstrings say to. Depth is whatever keeps a flat back.',
    ],
    thingsToAvoid: [
      'Rounding the lower back at the bottom.',
      'Bending the knees deeper as you descend. They stay soft, not active.',
      'Yanking the weight up with the back. Drive with the hips and glutes.',
    ],
    alternates: [
      { name: 'Single-leg Romanian deadlift', note: 'Same hinge with a balance demand. Good for catching hamstring asymmetry early.' },
      { name: 'Kettlebell swing', note: 'Explosive hinge. More conditioning, less time under tension, builds posterior chain snap.' },
      { name: 'Barbell Romanian deadlift', note: 'When dumbbells stop being heavy enough to leave reps in reserve at 2x10.' },
    ],
    photo: '/photos/romanian-deadlift.jpg',
    gif: '/gifs/romanian-deadlift.gif',
  },
  {
    slug: 'dumbbell-bench-press',
    name: 'Dumbbell bench press',
    block: 'strength',
    pattern: 'horizontal push',
    ...STRENGTH_DEFAULTS,
    description:
      'Lie flat on a bench with a dumbbell in each hand, feet planted on the floor. Start with dumbbells stacked over the chest, palms facing forward. Lower under control until the elbows are roughly level with the torso, at about a 75 degree angle from the body (not flared straight out). Press back up. Dumbbells let each side work independently and are easier on the shoulders than a barbell.',
    tips: [
      'Feet planted, shoulder blades pulled down and back into the bench.',
      'Lower under control, about two seconds down.',
      'Elbows around 75 degrees from the torso, not flared to 90.',
    ],
    thingsToAvoid: [
      'Flaring the elbows straight out. Hard on the shoulders.',
      'Bouncing the dumbbells off the chest.',
      'Crashing the dumbbells together at the top. They stack over the shoulders, not the sternum.',
    ],
    alternates: [
      { name: 'Push-up variations', note: 'Bodyweight horizontal push. Scale with incline (easier), feet elevated (harder), or a weighted vest.' },
      { name: 'Incline dumbbell press', note: 'Same pattern tilted up. Biases the upper chest and front delts.' },
      { name: 'Barbell bench press', note: 'Heavier loading ceiling. Use with a spotter or safety pins.' },
    ],
    photo: '/photos/dumbbell-bench-press.jpg',
    gif: '/gifs/dumbbell-bench-press.gif',
  },
  {
    slug: 'pull-up',
    name: 'Pull-up',
    block: 'strength',
    pattern: 'pull',
    ...STRENGTH_DEFAULTS,
    description:
      'Hang from a pull-up bar with hands slightly wider than shoulders, palms facing away. Pull the body up by driving the elbows down and back until the chin clears the bar, then lower under control all the way to a full hang. If full reps are too hard right now, use the assisted pull-up machine and dial the assistance so 2 sets of 8 leaves a couple reps in reserve. Reduce assistance over time as it gets easier.',
    tips: [
      'Lead with the elbows pulling down and back, not by curling with the arms.',
      'Full range every rep: chin over the bar at the top, full hang at the bottom.',
      'Control the descent (about two seconds) instead of dropping.',
    ],
    thingsToAvoid: [
      'Kipping or swinging to cheat reps up.',
      'Stopping short at the bottom, never reaching a full hang.',
      'Shrugging the shoulders up at the top instead of pulling the chest to the bar.',
    ],
    alternates: [
      { name: 'Chin-up', note: 'Palms facing you. Easier than a pull-up for most people, more biceps involvement.' },
      { name: 'Inverted row', note: 'Horizontal scaled pull under a bar. Good middle step if vertical pulls are still too hard even with assistance.' },
      { name: 'Single-arm dumbbell row', note: 'Unilateral horizontal pull. Easy to load progressively and isolates one side at a time.' },
    ],
    photo: '/photos/pull-up.jpg',
    gif: '/gifs/pull-up.gif',
  },
  {
    slug: 'dumbbell-shoulder-press',
    name: 'Dumbbell shoulder press',
    block: 'strength',
    pattern: 'vertical push',
    ...STRENGTH_DEFAULTS,
    description:
      'Sit on a bench with back support, dumbbells at the shoulders, palms facing forward. Press straight up until the arms lock out overhead with the dumbbells stacked over the shoulders. Lower under control to roughly ear height. Ribs stay pulled down: no arching the lower back to press more weight, that just turns it into a sloppy incline press.',
    tips: [
      'Ribs pulled down, glutes tight on the seat. Keep a long spine.',
      'Press in a straight line. Dumbbells track over the shoulders, not forward.',
      'Full lockout overhead each rep, biceps near the ears.',
    ],
    thingsToAvoid: [
      'Overarching the lower back to fake more range.',
      'Clanging the dumbbells together at the top.',
      'Half-repping out of the bottom. Bring them to ear height every time.',
    ],
    alternates: [
      { name: 'Barbell overhead press', note: 'Heavier loading ceiling. Demands more midline stability than the seated version.' },
      { name: 'Landmine press', note: 'Angled rather than straight overhead. Kinder on the shoulders if they get grumpy.' },
      { name: 'Pike push-up', note: 'Bodyweight vertical push. Scales toward eventual handstand push-ups.' },
    ],
    photo: '/photos/dumbbell-shoulder-press.jpg',
    gif: '/gifs/dumbbell-shoulder-press.gif',
  },
];

export const mobility: Exercise[] = [
  {
    slug: 'deep-squat-hold',
    name: 'Deep squat hold',
    block: 'mobility',
    pattern: 'deep squat position',
    ...MOBILITY_DEFAULTS,
    description:
      'Sit at the bottom of a deep squat with the feet flat and the heels firmly down. Place the elbows inside the knees and gently pry them open. Stay tall through the chest and breathe slowly into the back. The point is to restore comfortable load at end range: hip flexion, ankle dorsiflexion, and the ability to actually rest in the bottom of a squat.',
    tips: [
      'Pry the knees open with the elbows, just enough to feel a stretch.',
      'Breathe into the back, not the chest.',
      "If the heels lift, sit on a small plate or rolled mat until they don't.",
    ],
    thingsToAvoid: [
      'Heels lifting off the floor.',
      'Rounding the lower back hard. A little is fine, a lot means you need a heel lift.',
    ],
    alternates: [
      { name: '90/90 hip switch', note: 'Alternates internal and external rotation. Good as a warm-up into the deep squat.' },
      { name: 'Frog stretch', note: 'Quadruped deep hip flexion. Gentler entry point if the bottom of a squat feels too aggressive.' },
      { name: 'Goblet squat hold', note: 'Same bottom position, loaded. Builds capacity to actually rest there.' },
    ],
    photo: '/photos/deep-squat-hold.jpg',
    gif: '/gifs/deep-squat-hold.gif',
  },
  {
    slug: 'cossack-squat',
    name: 'Cossack squat',
    block: 'mobility',
    pattern: 'single-leg stability',
    ...MOBILITY_DEFAULTS,
    description:
      'Set up in a wide stance with the toes turned slightly out. Shift slowly to one side, bending that knee deeply while keeping the other leg straight and that heel down. The bent-side foot stays flat. Push the floor away to come back through center, then shift to the other side. Alternate sides slowly throughout the 30 seconds. This is one of the best moves for adductor length and unilateral hip control.',
    tips: [
      'Keep the extended leg straight with the toes pointing up if possible.',
      'Heel of the bent leg stays down.',
      'Move slowly. This is mobility work, not cardio.',
    ],
    thingsToAvoid: [
      'Rushing through reps.',
      'Letting the bent-side heel pop up.',
      'Collapsing forward instead of sinking into the hip.',
    ],
    alternates: [
      { name: 'Side lunge', note: 'Dynamic version, less depth. Easier place to start if the cossack is too aggressive.' },
      { name: 'Single-leg deadlift hold', note: 'Different single-leg challenge: balance plus hinge instead of squat.' },
      { name: 'Assisted pistol squat', note: 'Full single-leg squat using a strap or pole for support. Long-term goal version.' },
    ],
    photo: '/photos/cossack-squat.jpg',
    gif: '/gifs/cossack-squat.gif',
  },
  {
    slug: 'pancake-stretch',
    name: 'Pancake stretch',
    block: 'mobility',
    pattern: 'hip hinge length',
    ...MOBILITY_DEFAULTS,
    description:
      'Sit on the floor with legs as wide as is comfortable, toes pointing up. Hinge forward from the hips, leading with the chest, reaching the hands forward along the floor. The goal is hip flexion with a long spine, not folding from the upper back. Hold the deepest position you can while still breathing easily.',
    tips: [
      'Sit on a folded mat if the lower back rounds immediately.',
      'Lead with the chest, not the head.',
      'Keep breathing. Tension drops on the exhale.',
    ],
    thingsToAvoid: [
      'Rounding from the upper back to fake depth.',
      'Locking the knees so hard they ache. A tiny soft bend is fine.',
      'Bouncing.',
    ],
    alternates: [
      { name: 'Standing forward fold', note: 'Same hinge under gravity. Lets the hamstrings unload between breaths.' },
      { name: 'Seated straddle (one side at a time)', note: 'Focuses on one leg, easier to relax into than the centered pancake.' },
      { name: 'Jefferson curl', note: 'Loaded segmental flexion. Useful once the pancake hold feels easy and you want progressive stretch.' },
    ],
    photo: '/photos/pancake-stretch.jpg',
    gif: '/gifs/pancake-stretch.gif',
  },
  {
    slug: 'dead-hang',
    name: 'Dead hang',
    block: 'mobility',
    pattern: 'end-range overhead',
    ...MOBILITY_DEFAULTS,
    description:
      'Hang from a pull-up bar with a full grip, arms straight, shoulders relaxed. Let the body lengthen with the feet off the floor (or bent under if the bar is low). This decompresses the spine, opens the shoulders into full overhead flexion, and builds the grip endurance pull-ups depend on. Treat it as a passive hang, not an active one.',
    tips: [
      'Relax the shoulders. Let them ride up toward the ears at end range.',
      'Breathe slowly through the nose.',
      'Use chalk or a strap if grip is the limiter before the time is up.',
    ],
    thingsToAvoid: [
      'Actively shrugging or engaging the lats. This is a passive hang.',
      'Holding the breath.',
      'Kicking or swinging.',
    ],
    alternates: [
      { name: 'Active hang', note: 'Same bar, scaps pulled down and lats engaged. Builds the entry position for a pull-up.' },
      { name: 'One-foot-on-floor hang', note: 'Scaled version if grip cannot last 30 seconds yet. Use just enough foot pressure to last the time.' },
      { name: 'Overhead barbell hold', note: 'Loaded overhead opening if no bar is available. Light barbell pressed and held in lockout.' },
    ],
    photo: '/photos/dead-hang.jpg',
    gif: '/gifs/dead-hang.gif',
  },
  {
    slug: 'wall-handstand',
    name: 'Wall handstand',
    block: 'mobility',
    pattern: 'spinal segmentation',
    ...MOBILITY_DEFAULTS,
    description:
      'Set up chest-to-wall: hands about a hand-width from the wall, then kick or walk the feet up until the body is fully extended against the wall. Push the floor away through the shoulders, squeeze the ribs down to the hips, point the toes. If chest-to-wall feels too much right now, start back-to-wall with the hands further out and work toward it over weeks.',
    tips: [
      'Push the floor away. The shoulders should feel open, not crunched.',
      'Squeeze ribs to hips to close the front line.',
      'Look at the wall, not the floor.',
    ],
    thingsToAvoid: [
      'Letting the lower back sag into a banana arch.',
      'Bent elbows.',
      'Holding the breath.',
    ],
    alternates: [
      { name: 'Hollow hold', note: 'Same ribs-down line built on the floor. Trains the shape without the inversion demand.' },
      { name: 'Pike hold against wall', note: 'Feet on the wall, body in an L. Easier prerequisite, less inversion.' },
      { name: 'Back-to-wall handstand', note: 'Easier entry than chest-to-wall. Work toward chest-to-wall over weeks.' },
    ],
    photo: '/photos/wall-handstand.jpg',
    gif: '/gifs/wall-handstand.gif',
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
