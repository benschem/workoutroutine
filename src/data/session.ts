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

export type Location = 'gym' | 'home';

export type Alternate = {
  name: string;
  note: string;
};

export type BodyRegion =
  | 'shoulders'
  | 'chest'
  | 'biceps'
  | 'forearms'
  | 'abs'
  | 'obliques'
  | 'hip-flexors'
  | 'quads'
  | 'adductors'
  | 'upper-back'
  | 'lats'
  | 'triceps'
  | 'lower-back'
  | 'glutes'
  | 'hamstrings'
  | 'calves';

export type Exercise = {
  slug: string;
  name: string;
  block: Block;
  pattern: Pattern;
  sets: number;
  workSeconds: number;
  restSeconds: number;
  reps?: number;
  startingWeightKg?: number;
  weightIncrementKg?: number;
  description: string;
  tips: string[];
  thingsToAvoid: string[];
  alternates: Alternate[];
  regions: BodyRegion[];
  videoFront?: string;
  videoSide?: string;
};

export type PatternSlot = {
  pattern: Pattern;
  block: Block;
  variants: Record<Location, Exercise>;
};

export type Session = {
  restBetweenExercisesSeconds: { strength: number; mobility: number };
  getReadySeconds: number;
};

const STRENGTH_DEFAULTS = {
  sets: 3,
  workSeconds: 30,
  restSeconds: 90,
  reps: 8,
} as const;
const MOBILITY_DEFAULTS = {
  sets: 2,
  workSeconds: 30,
  restSeconds: 15,
} as const;

// ---------- Strength variants ----------

const gobletSquat: Exercise = {
  slug: 'goblet-squat',
  name: 'Goblet squat',
  block: 'strength',
  pattern: 'squat',
  ...STRENGTH_DEFAULTS,
  startingWeightKg: 20,
  weightIncrementKg: 2.5,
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
    {
      name: 'Front squat',
      note: 'Barbell rack position. Demands an upright torso and reasonable wrist/shoulder mobility, but unlocks heavier loads.',
    },
    {
      name: 'Bulgarian split squat',
      note: 'Rear foot on a bench. Single-leg, so it ruthlessly exposes side imbalances.',
    },
    {
      name: 'Heels-elevated dumbbell squat',
      note: 'Small wedge or plates under the heels. Useful if ankle dorsiflexion is the limiter on depth.',
    },
  ],
  regions: ['quads', 'glutes', 'adductors', 'abs'],
  videoFront: '/videos/goblet-squat-front.mp4',
  videoSide: '/videos/goblet-squat-side.mp4',
};

const bulgarianSplitSquat: Exercise = {
  slug: 'bulgarian-split-squat',
  name: 'Bulgarian split squat',
  block: 'strength',
  pattern: 'squat',
  ...STRENGTH_DEFAULTS,
  description:
    'Stand a stride length in front of a sturdy chair or bench with the rear foot resting laces-down on it. Front foot far enough forward that the knee tracks over the toes at the bottom and the torso stays vertical. Sink straight down until the back knee gently kisses the floor, then drive through the whole front foot to stand. The rear leg is a balance point, not a power source — push from the front. Single-leg work ruthlessly exposes side imbalances, which is exactly the point at home.',
  tips: [
    'Front foot stays planted. Drive through the whole foot, not just the toes.',
    'Torso stays upright. Hinging forward turns this into a lunge.',
    'Pause briefly at the bottom to kill momentum.',
  ],
  thingsToAvoid: [
    'Knee caving inward on the way up.',
    'Letting the back knee crash into the floor.',
    'Loading the rear leg. The front leg does the work.',
  ],
  alternates: [
    {
      name: 'Tempo split squat',
      note: 'Three seconds down, one second pause at the bottom. Time under tension scales the move without load.',
    },
    {
      name: 'Front foot elevation',
      note: 'Place the front foot on a small box to increase bottom range and bias the glutes further.',
    },
    {
      name: 'Loaded carry',
      note: 'Hold a backpack against the chest once 2x10 unloaded feels easy. Scales for years.',
    },
  ],
  regions: ['quads', 'glutes', 'hamstrings', 'abs'],
  videoFront: '/videos/bulgarian-split-squat-front.mp4',
  videoSide: '/videos/bulgarian-split-squat-side.mp4',
};

const romanianDeadlift: Exercise = {
  slug: 'romanian-deadlift',
  name: 'Romanian deadlift',
  block: 'strength',
  pattern: 'hinge',
  ...STRENGTH_DEFAULTS,
  startingWeightKg: 30,
  weightIncrementKg: 2.5,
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
    {
      name: 'Single-leg Romanian deadlift',
      note: 'Same hinge with a balance demand. Good for catching hamstring asymmetry early.',
    },
    {
      name: 'Kettlebell swing',
      note: 'Explosive hinge. More conditioning, less time under tension, builds posterior chain snap.',
    },
    {
      name: 'Barbell Romanian deadlift',
      note: 'When dumbbells stop being heavy enough to leave reps in reserve at 2x10.',
    },
  ],
  regions: ['hamstrings', 'glutes', 'lower-back', 'forearms'],
  videoFront: '/videos/romanian-deadlift-front.mp4',
  videoSide: '/videos/romanian-deadlift-side.mp4',
};

const singleLegRomanianDeadlift: Exercise = {
  slug: 'single-leg-romanian-deadlift',
  name: 'Single-leg Romanian deadlift',
  block: 'strength',
  pattern: 'hinge',
  ...STRENGTH_DEFAULTS,
  description:
    'Stand on one leg, the other leg straight behind. Hinge at the hips, letting the back leg lift as the chest lowers, until the torso and back leg form a roughly horizontal line. Drive the standing-leg heel down to come back up, keeping the hips square the whole time. Without load, the balance and unilateral demand replace the weight — done slowly, it ruthlessly exposes hamstring asymmetry.',
  tips: [
    'Hips stay square. Imagine headlights on the hip bones pointing at the floor.',
    'Soft knee on the standing leg, not bent into a squat.',
    'Move slowly. Speed hides asymmetry.',
  ],
  thingsToAvoid: [
    'Hips rotating open (heel of the back leg drifting outward).',
    'Rounding the lower back at the bottom.',
    'Rushing reps. This is balance and control work.',
  ],
  alternates: [
    {
      name: 'Tempo SL-RDL',
      note: 'Three seconds down, one second at the bottom. Time under tension scales without load.',
    },
    {
      name: 'Loaded SL-RDL',
      note: 'Hold a backpack on the non-standing-leg side to add asymmetric load.',
    },
    {
      name: 'Deficit version',
      note: 'Stand on a low box, reaching toward the floor with the free hand to extend hinge depth.',
    },
  ],
  regions: ['hamstrings', 'glutes', 'lower-back', 'obliques'],
  videoFront: '/videos/single-leg-romanian-deadlift-front.mp4',
  videoSide: '/videos/single-leg-romanian-deadlift-side.mp4',
};

const dumbbellBenchPress: Exercise = {
  slug: 'dumbbell-bench-press',
  name: 'Dumbbell bench press',
  block: 'strength',
  pattern: 'horizontal push',
  ...STRENGTH_DEFAULTS,
  startingWeightKg: 15,
  weightIncrementKg: 2.5,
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
    {
      name: 'Push-up variations',
      note: 'Bodyweight horizontal push. Scale with incline (easier), feet elevated (harder), or a weighted vest.',
    },
    {
      name: 'Incline dumbbell press',
      note: 'Same pattern tilted up. Biases the upper chest and front delts.',
    },
    {
      name: 'Barbell bench press',
      note: 'Heavier loading ceiling. Use with a spotter or safety pins.',
    },
  ],
  regions: ['chest', 'shoulders', 'triceps'],
  videoFront: '/videos/dumbbell-bench-press-front.mp4',
  videoSide: '/videos/dumbbell-bench-press-side.mp4',
};

const pushUp: Exercise = {
  slug: 'push-up',
  name: 'Push-up',
  block: 'strength',
  pattern: 'horizontal push',
  ...STRENGTH_DEFAULTS,
  description:
    "Hands flat on the floor slightly wider than shoulders, body in one straight line from ankles to head. Lower under control until the chest is roughly a fist's width from the floor, then press back up. Elbows track at about 45 degrees from the torso, not flared straight out. Whole body stays rigid: glutes squeezed, ribs pulled down, core braced. The plank position is half the work.",
  tips: [
    'Body stays in one rigid line. No sagging hips, no piked hips.',
    'Lower under control, about two seconds down.',
    'Full lockout at the top each rep.',
  ],
  thingsToAvoid: [
    'Flaring the elbows out to 90 degrees.',
    'Sagging the lower back into a banana.',
    'Half-repping. Chest comes close to the floor every time.',
  ],
  alternates: [
    {
      name: 'Incline push-up',
      note: 'Hands on a counter or sturdy surface. Easier — use this to build volume before regressing to floor reps.',
    },
    {
      name: 'Decline push-up',
      note: 'Feet on a chair or bench. Harder, biases the upper chest.',
    },
    {
      name: 'Archer push-up',
      note: 'Lower toward one hand at a time. Long path toward one-arm push-ups.',
    },
  ],
  regions: ['chest', 'shoulders', 'triceps', 'abs'],
  videoFront: '/videos/push-up-front.mp4',
  videoSide: '/videos/push-up-side.mp4',
};

const pullUp: Exercise = {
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
    {
      name: 'Chin-up',
      note: 'Palms facing you. Easier than a pull-up for most people, more biceps involvement.',
    },
    {
      name: 'Inverted row',
      note: 'Horizontal scaled pull under a bar. Good middle step if vertical pulls are still too hard even with assistance.',
    },
    {
      name: 'Single-arm dumbbell row',
      note: 'Unilateral horizontal pull. Easy to load progressively and isolates one side at a time.',
    },
  ],
  regions: ['lats', 'biceps', 'upper-back', 'forearms'],
  videoFront: '/videos/pull-up-front.mp4',
  videoSide: '/videos/pull-up-side.mp4',
};

const invertedRow: Exercise = {
  slug: 'inverted-row',
  name: 'Inverted row',
  block: 'strength',
  pattern: 'pull',
  ...STRENGTH_DEFAULTS,
  description:
    'Lie under a sturdy table (or two chairs supporting a broomstick across the seats — test the stability first) with arms extended up, grip slightly wider than shoulders. Body in one straight line from heels to head, heels on the floor. Pull the chest up to the table edge, leading with the elbows, then lower under control. The horizontal angle scales the move: heels on the floor is the entry version; feet on a chair is harder; one-arm rows are the long path. Pure bodyweight pull, no bar required.',
  tips: [
    'Squeeze the shoulder blades together at the top.',
    'Body stays rigid — no piking or sagging.',
    'Lower slow, about two seconds down.',
  ],
  thingsToAvoid: [
    'Bending at the hips to shorten the lever and cheat reps.',
    'Letting the elbows flare without pulling the chest up.',
    'Shrugging the shoulders toward the ears.',
  ],
  alternates: [
    {
      name: 'Heels-elevated row',
      note: 'Feet on a chair, more horizontal. Harder.',
    },
    {
      name: 'Tempo row',
      note: 'Three seconds down, one second hold at the top. Time under tension scales without load.',
    },
    {
      name: 'Archer / one-arm row',
      note: 'When 2x10 feels easy, work toward one-arm rows holding the table edge.',
    },
  ],
  regions: ['upper-back', 'lats', 'biceps', 'forearms'],
  videoFront: '/videos/inverted-row-front.mp4',
  videoSide: '/videos/inverted-row-side.mp4',
};

const dumbbellShoulderPress: Exercise = {
  slug: 'dumbbell-shoulder-press',
  name: 'Dumbbell shoulder press',
  block: 'strength',
  pattern: 'vertical push',
  ...STRENGTH_DEFAULTS,
  startingWeightKg: 10,
  weightIncrementKg: 1,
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
    {
      name: 'Barbell overhead press',
      note: 'Heavier loading ceiling. Demands more midline stability than the seated version.',
    },
    {
      name: 'Landmine press',
      note: 'Angled rather than straight overhead. Kinder on the shoulders if they get grumpy.',
    },
    {
      name: 'Pike push-up',
      note: 'Bodyweight vertical push. Scales toward eventual handstand push-ups.',
    },
  ],
  regions: ['shoulders', 'triceps', 'upper-back', 'abs'],
  videoFront: '/videos/dumbbell-shoulder-press-front.mp4',
  videoSide: '/videos/dumbbell-shoulder-press-side.mp4',
};

const pikePushUp: Exercise = {
  slug: 'pike-push-up',
  name: 'Pike push-up',
  block: 'strength',
  pattern: 'vertical push',
  ...STRENGTH_DEFAULTS,
  description:
    'Start in a downward dog: hands shoulder-width, feet walked in close enough that the hips are piked high overhead. Bend the elbows, lowering the crown of the head toward the floor between the hands, then press back up. The angle of the torso (closer to vertical) determines how much it loads the shoulders. Scale up by walking the feet in further, or by elevating them on a chair for a near-handstand angle.',
  tips: [
    'Hands directly under the shoulders at the top, not in front.',
    'Lower until the head lightly touches the floor (or as close as you can).',
    'Press through the heels of the hands, elbows close to the head.',
  ],
  thingsToAvoid: [
    'Letting the elbows flare wide.',
    'Half-repping at the top.',
    'Treating it like a regular push-up. The angle is everything.',
  ],
  alternates: [
    {
      name: 'Feet-elevated pike push-up',
      note: 'Feet on a chair or bench. More vertical, harder.',
    },
    {
      name: 'Wall-supported handstand push-up',
      note: 'Once feet-elevated feels easy. Chest-to-wall handstand, lower head to floor, press up.',
    },
    {
      name: 'Negative HSPU',
      note: 'Three-second lowers from a wall handstand. Path toward full handstand push-ups.',
    },
  ],
  regions: ['shoulders', 'triceps', 'upper-back'],
  videoFront: '/videos/pike-push-up-front.mp4',
  videoSide: '/videos/pike-push-up-side.mp4',
};

// ---------- Mobility variants ----------

const deepSquatHold: Exercise = {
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
    {
      name: '90/90 hip switch',
      note: 'Alternates internal and external rotation. Good as a warm-up into the deep squat.',
    },
    {
      name: 'Frog stretch',
      note: 'Quadruped deep hip flexion. Gentler entry point if the bottom of a squat feels too aggressive.',
    },
    {
      name: 'Goblet squat hold',
      note: 'Same bottom position, loaded. Builds capacity to actually rest there.',
    },
  ],
  regions: ['adductors', 'hip-flexors', 'lower-back'],
};

const cossackSquat: Exercise = {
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
    {
      name: 'Side lunge',
      note: 'Dynamic version, less depth. Easier place to start if the cossack is too aggressive.',
    },
    {
      name: 'Single-leg deadlift hold',
      note: 'Different single-leg challenge: balance plus hinge instead of squat.',
    },
    {
      name: 'Assisted pistol squat',
      note: 'Full single-leg squat using a strap or pole for support. Long-term goal version.',
    },
  ],
  regions: ['adductors', 'glutes', 'quads', 'hamstrings'],
};

const pancakeStretch: Exercise = {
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
    {
      name: 'Standing forward fold',
      note: 'Same hinge under gravity. Lets the hamstrings unload between breaths.',
    },
    {
      name: 'Seated straddle (one side at a time)',
      note: 'Focuses on one leg, easier to relax into than the centered pancake.',
    },
    {
      name: 'Jefferson curl',
      note: 'Loaded segmental flexion. Useful once the pancake hold feels easy and you want progressive stretch.',
    },
  ],
  regions: ['hamstrings', 'lower-back', 'adductors'],
};

const deadHang: Exercise = {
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
    {
      name: 'Active hang',
      note: 'Same bar, scaps pulled down and lats engaged. Builds the entry position for a pull-up.',
    },
    {
      name: 'One-foot-on-floor hang',
      note: 'Scaled version if grip cannot last 30 seconds yet. Use just enough foot pressure to last the time.',
    },
    {
      name: 'Overhead barbell hold',
      note: 'Loaded overhead opening if no bar is available. Light barbell pressed and held in lockout.',
    },
  ],
  regions: ['lats', 'shoulders', 'forearms'],
  videoFront: '/videos/dead-hang-front.mp4',
  videoSide: '/videos/dead-hang-side.mp4',
};

const supineFloorReach: Exercise = {
  slug: 'supine-floor-reach',
  name: 'Supine floor reach',
  block: 'mobility',
  pattern: 'end-range overhead',
  ...MOBILITY_DEFAULTS,
  description:
    "Lie on the back with the knees bent and feet flat. Hold a broomstick or dowel overhead with straight arms, hands roughly shoulder-width. Reach the stick back overhead toward the floor behind you, keeping the arms straight and the lower back pressed into the floor. Hold at end range, breathing slowly. The dowel is optional — empty hands work fine, the stick just keeps the arms from drifting apart and makes the stretch more honest. This is end-range shoulder flexion: the same opening a dead hang gives, without the bar. TODO: replace the dead hang's grip-training side benefit some other way if it starts to matter (it will, long-term).",
  tips: [
    'Ribs stay down. The lower back stays pressed into the floor.',
    'Arms stay straight. Bending the elbows fakes range.',
    'Breathe slowly. Tension drops on the exhale.',
  ],
  thingsToAvoid: [
    'Arching the lower back to fake more range.',
    'Bending the elbows.',
    'Forcing past sharp pain. End range, not panic range.',
  ],
  alternates: [
    {
      name: 'Wall slide',
      note: 'Back against wall, arms in a goalpost, slide overhead. Active version, builds the same range.',
    },
    {
      name: 'Prone Y-hold',
      note: 'Face down, arms in a Y, lift and hold. Active end-range, hits posterior shoulder.',
    },
    {
      name: 'Hang from any overhead bar',
      note: 'A doorway pull-up bar restores the grip-training benefit this move lacks.',
    },
  ],
  regions: ['lats', 'shoulders', 'upper-back'],
};

const wallHandstand: Exercise = {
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
    {
      name: 'Hollow hold',
      note: 'Same ribs-down line built on the floor. Trains the shape without the inversion demand.',
    },
    {
      name: 'Pike hold against wall',
      note: 'Feet on the wall, body in an L. Easier prerequisite, less inversion.',
    },
    {
      name: 'Back-to-wall handstand',
      note: 'Easier entry than chest-to-wall. Work toward chest-to-wall over weeks.',
    },
  ],
  regions: ['shoulders', 'abs', 'upper-back', 'lower-back'],
};

// ---------- Pattern slots ----------

export const strengthSlots: PatternSlot[] = [
  {
    pattern: 'squat',
    block: 'strength',
    variants: { gym: gobletSquat, home: bulgarianSplitSquat },
  },
  {
    pattern: 'hinge',
    block: 'strength',
    variants: { gym: romanianDeadlift, home: singleLegRomanianDeadlift },
  },
  {
    pattern: 'horizontal push',
    block: 'strength',
    variants: { gym: dumbbellBenchPress, home: pushUp },
  },
  {
    pattern: 'pull',
    block: 'strength',
    variants: { gym: pullUp, home: invertedRow },
  },
  {
    pattern: 'vertical push',
    block: 'strength',
    variants: { gym: dumbbellShoulderPress, home: pikePushUp },
  },
];

export const mobilitySlots: PatternSlot[] = [
  {
    pattern: 'deep squat position',
    block: 'mobility',
    variants: { gym: deepSquatHold, home: deepSquatHold },
  },
  {
    pattern: 'single-leg stability',
    block: 'mobility',
    variants: { gym: cossackSquat, home: cossackSquat },
  },
  {
    pattern: 'hip hinge length',
    block: 'mobility',
    variants: { gym: pancakeStretch, home: pancakeStretch },
  },
  {
    pattern: 'end-range overhead',
    block: 'mobility',
    variants: { gym: deadHang, home: supineFloorReach },
  },
  {
    pattern: 'spinal segmentation',
    block: 'mobility',
    variants: { gym: wallHandstand, home: wallHandstand },
  },
];

export function exercisesFor(location: Location, block: Block): Exercise[] {
  const slots = block === 'strength' ? strengthSlots : mobilitySlots;
  return slots.map((slot) => slot.variants[location]);
}

export const session: Session = {
  restBetweenExercisesSeconds: { strength: 90, mobility: 15 },
  getReadySeconds: 5,
};

// Dedup by object reference — shared mobility variants appear once.
function uniqueByRef<T>(items: T[]): T[] {
  const seen = new Set<T>();
  const out: T[] = [];
  for (const item of items) {
    if (!seen.has(item)) {
      seen.add(item);
      out.push(item);
    }
  }
  return out;
}

export const allExercises: Exercise[] = uniqueByRef([
  ...strengthSlots.flatMap((slot) => [slot.variants.gym, slot.variants.home]),
  ...mobilitySlots.flatMap((slot) => [slot.variants.gym, slot.variants.home]),
]);

export const exerciseBySlug: Record<string, Exercise> = Object.fromEntries(
  allExercises.map((exercise) => [exercise.slug, exercise]),
);

// One short paragraph per pattern explaining why it earns a slot in the
// template. Surfaced on the exercise show page so a future swap stays
// principled — pick a new exercise that fills the same pattern, not just
// one that "looks similar".
export const patternRationales: Record<Pattern, string> = {
  squat:
    'Loaded knee bend under hip flexion. The same pattern that gets you off the floor, out of a chair, and onto a toilet. Lose this and daily life shrinks first. It also loads the biggest muscles in the leg — quads, glutes, adductors — under high tension, which is half of what strength training is for.',
  hinge:
    'Bending forward to pick something heavy up without trashing the lower back. The posterior chain — hamstrings, glutes, and spinal erectors — is the engine for sprinting, jumping, and any honest lift off the ground. Most lower-back injuries trace to a hinge pattern never trained or long lost, not to deadlifts being inherently dangerous.',
  'horizontal push':
    'Pressing weight away from the chest. The simplest test of upper-body pressing strength, and one of the few patterns that loads the chest and triceps under serious tension. Underdone, it shows up as round-shouldered posture and weak everyday pushing — getting up off the floor, shoving a heavy door, catching yourself in a fall.',
  'vertical push':
    'Pressing overhead. The position most adults lose strength in first. If you can no longer press something light over your head, putting groceries on a top shelf or a kid on your shoulders quietly turns into a risk. Trains the shoulders and triceps in their full range, and keeps overhead capacity alive for hangs, handstands, and pull-ups.',
  pull:
    "Pulling the body up or pulling weight toward the body. Directly counters the front-loaded posture every desk job builds. Lats, mid-back, biceps. Without a vertical or horizontal pull each week, the chest and shoulders quietly round forward while the upper back atrophies — the textbook 'computer body'.",
  'deep squat position':
    'End-range hip flexion plus ankle dorsiflexion plus a long spine. Most adults lose the ability to comfortably rest at the bottom of a squat by their 30s. Recovering it restores everything from picking things up off the floor without folding the lower back to actually using the bottom of a squat as a position, not just a turnaround point.',
  'end-range overhead':
    "Full shoulder flexion — arms straight up next to the ears, ribs down. The position most adults lose first and notice last. Maintained, it keeps the shoulders healthy for overhead pressing, handstands, hanging, and the everyday act of reaching. Lost, it's the first piece of the cascade that ends in 'I can't lift my arm over my head anymore'.",
  'hip hinge length':
    'Hamstring and posterior chain length through the hinge. When the hamstrings are short, the spine quietly takes over and flexes to make up the range — exactly what wrecks lower backs under load. Restoring length here protects deadlifts, lets you actually hinge, and reopens a chunk of range most adults forget they used to have.',
  'spinal segmentation':
    'The ability to flex, extend, and stack the spine through its full range under control. The opposite of moving the spine as one rigid block. Underdone, the spine becomes either too stiff (everything ends up hinging at the lower back) or too sloppy (the hinge collapses under load). Either failure mode hurts.',
  'single-leg stability':
    'Standing on one leg under control. Half of every step you take, all of running, and the first thing that quietly disappears as balance erodes with age. Trains the small stabilisers around the hip and ankle that bilateral work hides — the lifts that ruthlessly expose which side is weaker, before a fall does.',
};

// Other exercises in the template that fill the same pattern as `slug`.
// Used on the show page to make swapping principled: drop one variant,
// pick another that fills the same slot.
export function swapCandidatesFor(slug: string): Exercise[] {
  const exercise = exerciseBySlug[slug];
  if (!exercise) return [];
  return allExercises.filter(
    (e) => e.pattern === exercise.pattern && e.slug !== slug,
  );
}
