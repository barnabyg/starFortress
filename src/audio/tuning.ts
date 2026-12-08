import { powerTuning } from "../engine/index.ts";

/** Audio tuning in one place. Expect to tune by ear. */
export const audioTuning = {
  hum: {
    /** Hum fundamental with the reactor cold, Hz. */
    basePitch: 38,
    /** Pitch added per PU of reactor output, Hz. */
    pitchPerPu: 0.3,
    /** Reactor output that gives the loudest hum (level 1), PU. */
    fullOutput: powerTuning.modeOutput.overdrive,
  },
  /** Life-support power that runs the ventilation at full, PU (the default allocation). */
  lifeSupportFullPower: 8,
  /**
   * Simulation seconds before the same sound can play again. Stops a salvo of launches or a
   * burst of intercepts from stacking dozens of identical sounds.
   */
  cooldown: {
    "alarm.incoming": 8,
    "alarm.fire": 8,
    "alarm.breach": 8,
    "alarm.containment": 6,
    pdBurst: 0.12,
    hullHit: 0.15,
    distantExplosion: 0.3,
  },
} as const;
