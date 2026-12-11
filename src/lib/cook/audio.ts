/** Tiny WebAudio helpers: the timer alarm and the knife-practice tick. Browser only. */

let ctx: AudioContext | null = null;

/** Call from a click handler so the browser lets sound play later. */
export function unlockAudio(): void {
  if (typeof window === "undefined") return;
  try {
    const Ctor =
      window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return;
    ctx = ctx ?? new Ctor();
    if (ctx.state === "suspended") void ctx.resume();
  } catch {
    /* sound is a nicety, never a requirement */
  }
}

function beep(freq: number, startOffset: number, length: number, volume: number, type: OscillatorType) {
  if (!ctx) return;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  const t0 = ctx.currentTime + startOffset;
  osc.type = type;
  osc.frequency.value = freq;
  gain.gain.setValueAtTime(0.0001, t0);
  gain.gain.exponentialRampToValueAtTime(volume, t0 + 0.02);
  gain.gain.exponentialRampToValueAtTime(0.0001, t0 + length);
  osc.connect(gain).connect(ctx.destination);
  osc.start(t0);
  osc.stop(t0 + length + 0.05);
}

/** Three rising double-beeps, plus a buzz on phones. */
export function playAlarm(): void {
  try {
    unlockAudio();
    for (let i = 0; i < 3; i++) {
      beep(880, i * 0.7, 0.18, 0.25, "triangle");
      beep(1175, i * 0.7 + 0.25, 0.18, 0.25, "triangle");
    }
    navigator.vibrate?.([250, 120, 250, 120, 250]);
  } catch {
    /* ignore */
  }
}

/** A short wooden "tock" for each practice cut. */
export function playTick(): void {
  try {
    unlockAudio();
    beep(220, 0, 0.07, 0.2, "square");
  } catch {
    /* ignore */
  }
}
