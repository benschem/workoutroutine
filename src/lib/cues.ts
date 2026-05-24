// Audio + haptic + wake lock — the side-effect layer.
//
// Audio:
//   - Synthesized via Web Audio (no asset fetches).
//   - unlock() must be called inside a user gesture (Start session's "Let's go" handler);
//     resume() on every visibility-visible covers backgrounding.
// Haptic:
//   - navigator.vibrate(), no-op on iOS.
// Wake lock:
//   - Held for the duration of the active session.
//   - The browser releases on hide; reacquireWakeLock() on visibility-visible
//     re-requests if available.

type WindowWithWebkitAudio = Window &
  typeof globalThis & {
    webkitAudioContext?: typeof AudioContext;
  };

let audioCtx: AudioContext | null = null;

function ensureCtx(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (audioCtx) return audioCtx;
  const W = window as WindowWithWebkitAudio;
  const Ctor = window.AudioContext ?? W.webkitAudioContext;
  if (!Ctor) return null;
  try {
    audioCtx = new Ctor();
  } catch {
    return null;
  }
  return audioCtx;
}

// Call inside the "Let's go" gesture handler. iOS Web Audio policy: a single
// user-gesture-driven resume() + a near-silent priming oscillator unlocks the
// context for the rest of the page's lifetime.
export function unlockAudio(): void {
  const ctx = ensureCtx();
  if (!ctx) return;
  void ctx.resume().catch(() => undefined);
  try {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    gain.gain.value = 0;
    osc.connect(gain).connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.01);
  } catch {
    // ignore — best-effort priming
  }
}

// Call on visibility-visible to recover from background suspension.
export function resumeAudio(): void {
  if (!audioCtx) return;
  if (audioCtx.state === 'suspended') {
    void audioCtx.resume().catch(() => undefined);
  }
}

function isAudible(): AudioContext | null {
  const ctx = audioCtx;
  if (!ctx) return null;
  if (ctx.state !== 'running') return null;
  return ctx;
}

// One short tone shaped by an attack-release gain envelope.
function blip(
  ctx: AudioContext,
  startOffset: number,
  durationMs: number,
  startFreq: number,
  endFreq: number,
  peakGain: number,
  type: OscillatorType = 'sine',
): void {
  const start = ctx.currentTime + startOffset;
  const end = start + durationMs / 1000;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(startFreq, start);
  if (endFreq !== startFreq) {
    osc.frequency.exponentialRampToValueAtTime(Math.max(endFreq, 1), end);
  }
  gain.gain.setValueAtTime(0, start);
  gain.gain.linearRampToValueAtTime(peakGain, start + 0.008);
  gain.gain.exponentialRampToValueAtTime(0.0001, end);
  osc.connect(gain).connect(ctx.destination);
  osc.start(start);
  osc.stop(end + 0.02);
}

// Rising chirp — fires when a work phase ends (entering a rest).
export function cueWorkEnd(): void {
  const ctx = isAudible();
  if (!ctx) return;
  blip(ctx, 0, 220, 660, 990, 0.22, 'sine');
}

// Descending chirp — fires when a rest (or get-ready) ends and work begins.
export function cueRestEnd(): void {
  const ctx = isAudible();
  if (!ctx) return;
  blip(ctx, 0, 260, 990, 520, 0.22, 'sine');
}

// Short click — fires once at each of the 3-2-1 countdown thresholds.
export function cueCountdownTick(): void {
  const ctx = isAudible();
  if (!ctx) return;
  blip(ctx, 0, 90, 880, 880, 0.18, 'triangle');
}

// Three-note chord — fires once on entering 'done'.
export function cueDone(): void {
  const ctx = isAudible();
  if (!ctx) return;
  blip(ctx, 0, 600, 523.25, 523.25, 0.18, 'sine'); // C5
  blip(ctx, 0.04, 600, 659.25, 659.25, 0.16, 'sine'); // E5
  blip(ctx, 0.08, 700, 783.99, 783.99, 0.16, 'sine'); // G5
}

// ---- Haptic ---------------------------------------------------------------

function safeVibrate(pattern: number | number[]): void {
  if (typeof navigator === 'undefined') return;
  if (typeof navigator.vibrate !== 'function') return;
  try {
    navigator.vibrate(pattern);
  } catch {
    // ignore
  }
}

export function hapticTransition(): void {
  safeVibrate(40);
}

export function hapticCountdown(): void {
  safeVibrate(20);
}

export function hapticDone(): void {
  safeVibrate([60, 60, 60, 60, 120]);
}

// ---- Wake lock ------------------------------------------------------------

type WakeLockSentinelLike = {
  released?: boolean;
  release(): Promise<void>;
  addEventListener(type: 'release', listener: () => void): void;
};

type WakeLockApi = {
  request(type: 'screen'): Promise<WakeLockSentinelLike>;
};

function getWakeLockApi(): WakeLockApi | null {
  if (typeof navigator === 'undefined') return null;
  const nav = navigator as Navigator & { wakeLock?: WakeLockApi };
  return nav.wakeLock ?? null;
}

let wakeLock: WakeLockSentinelLike | null = null;
let wakeLockWanted = false;

export async function acquireWakeLock(): Promise<void> {
  wakeLockWanted = true;
  const api = getWakeLockApi();
  if (!api) return;
  if (wakeLock && wakeLock.released === false) return;
  try {
    const sentinel = await api.request('screen');
    sentinel.addEventListener('release', () => {
      // Browser releases on hide; we clear our reference but stay "wanted"
      // so visibility-visible (and the next user gesture) reacquires.
      wakeLock = null;
    });
    wakeLock = sentinel;
  } catch {
    // Common reasons: page not visible, no recent user gesture (iOS),
    // Low Power Mode, permission denied. TimerScreen retries on every
    // pointerdown, so silent failure is recoverable.
  }
}

export async function reacquireWakeLock(): Promise<void> {
  if (!wakeLockWanted) return;
  await acquireWakeLock();
}

export async function releaseWakeLock(): Promise<void> {
  wakeLockWanted = false;
  const sentinel = wakeLock;
  wakeLock = null;
  if (!sentinel) return;
  try {
    await sentinel.release();
  } catch {
    // ignore
  }
}
