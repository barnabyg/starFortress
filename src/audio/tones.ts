/**
 * Procedural alarm tones as data. Each alarm class has its own waveform and rhythm so the
 * player can tell them apart by ear (design doc §8.4). `synth.ts` plays these with Web Audio.
 */
export type AlarmClass = "incoming" | "fire" | "breach" | "containment";

export interface ToneStep {
  /** Start frequency, Hz. */
  freq: number;
  /** Frequency glided to by the end of the step, Hz; steady when omitted. */
  glideTo?: number;
  /** Seconds the step sounds. */
  duration: number;
  /** Seconds of silence after the step. */
  gap: number;
}

export interface AlarmTone {
  wave: "sine" | "square" | "sawtooth" | "triangle";
  steps: readonly ToneStep[];
  /** Times the step pattern plays. */
  repeats: number;
}

export const alarmTones: Record<AlarmClass, AlarmTone> = {
  /** Incoming fire: quick high two-tone pips. */
  incoming: {
    wave: "square",
    steps: [
      { freq: 1320, duration: 0.09, gap: 0.03 },
      { freq: 990, duration: 0.09, gap: 0.12 },
    ],
    repeats: 3,
  },
  /** Fire on board: a rising, warbling whoop. */
  fire: {
    wave: "sawtooth",
    steps: [{ freq: 500, glideTo: 950, duration: 0.45, gap: 0.08 }],
    repeats: 3,
  },
  /** Hull breach: a slow, low klaxon. */
  breach: {
    wave: "square",
    steps: [{ freq: 210, glideTo: 190, duration: 0.6, gap: 0.3 }],
    repeats: 2,
  },
  /** Reactor containment: rapid shrill triple beeps, falling. */
  containment: {
    wave: "triangle",
    steps: [
      { freq: 1760, duration: 0.06, gap: 0.04 },
      { freq: 1760, duration: 0.06, gap: 0.04 },
      { freq: 1760, glideTo: 880, duration: 0.2, gap: 0.2 },
    ],
    repeats: 2,
  },
};
