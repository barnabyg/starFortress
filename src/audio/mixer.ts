/**
 * Audio mixer: the Web Audio graph. Three buses (voice, effects, ambience) with their own
 * volume, all into a master gain. Plays `AudioPlan`s from the director.
 *
 *   voiceInput ─────────────────────────────► voice bus ───┐
 *   one-shots ──────────────────────────────► effects bus ─┼─► master ─► speakers
 *   muffled one-shots, PD rattle ─► hull LPF ─┘             │
 *   reactor hum, ventilation ───────────────► ambience bus ┘
 */
import type { Ambience, SoundCue, SoundId } from "./director.ts";
import { noiseBuffer, synths } from "./synth.ts";
import type { AudioBus, Volumes } from "./volume.ts";

export interface Mixer {
  readonly context: AudioContext;
  /**
   * Where voice playback (#13) connects its output, after its own intercom filter. The voice
   * bus applies the voice volume.
   */
  readonly voiceInput: AudioNode;
  play(cue: SoundCue): void;
  /** Play a one-shot effect directly, e.g. a control sound. */
  playEffect(sound: SoundId): void;
  setAmbience(ambience: Ambience): void;
  setVolumes(volumes: Readonly<Volumes>): void;
}

/** Seconds for continuous parameters to glide to a new value, so changes never click. */
const SMOOTHING = 0.25;
/** Cut-off for sounds heard through the hull, Hz. */
const HULL_CUTOFF = 420;
const HUM_PEAK = 0.35;
const VENT_PEAK = 0.12;
const RATTLE_PEAK = 0.4;
/** PD rattle modulation rate, Hz. */
const RATTLE_RATE = 22;

/**
 * `muted` silences the master output while the graph still runs, so automated runs exercise
 * every sound without playing it through the speakers.
 */
export function createMixer(
  context: AudioContext,
  volumes: Readonly<Volumes>,
  options: { muted?: boolean } = {},
): Mixer {
  const master = context.createGain();
  if (options.muted) master.gain.value = 0;
  master.connect(context.destination);

  const buses = {} as Record<AudioBus, GainNode>;
  for (const bus of ["voice", "effects", "ambience"] as const) {
    const gain = context.createGain();
    gain.gain.value = volumes[bus];
    gain.connect(master);
    buses[bus] = gain;
  }

  const hull = context.createBiquadFilter();
  hull.type = "lowpass";
  hull.frequency.value = HULL_CUTOFF;
  hull.connect(buses.effects);

  const ambience = createAmbience(context, buses.ambience, hull);

  const playEffect = (sound: SoundId, muffled = false): void => {
    if (context.state !== "running") return;
    synths[sound](context, muffled ? hull : buses.effects);
  };

  return {
    context,
    voiceInput: buses.voice,
    play(cue) {
      playEffect(cue.sound, cue.muffled === true);
    },
    playEffect,
    setAmbience(next) {
      ambience.set(next);
    },
    setVolumes(next) {
      for (const bus of ["voice", "effects", "ambience"] as const) {
        buses[bus].gain.setTargetAtTime(next[bus], context.currentTime, 0.05);
      }
    },
  };
}

/** The continuous bridge sounds: reactor hum, ventilation and PD rattle. */
function createAmbience(
  ctx: AudioContext,
  out: AudioNode,
  hull: AudioNode,
): { set: (ambience: Ambience) => void } {
  const humGain = ctx.createGain();
  humGain.gain.value = 0;
  const humFilter = ctx.createBiquadFilter();
  humFilter.type = "lowpass";
  humFilter.frequency.value = 220;
  humFilter.connect(humGain).connect(out);
  // Fundamental, sub-octave and second harmonic, slightly detuned so the hum beats slowly.
  const humVoices = [
    { wave: "sawtooth", ratio: 1, level: 0.5, detune: 0 },
    { wave: "sine", ratio: 0.5, level: 0.8, detune: 3 },
    { wave: "sine", ratio: 2, level: 0.25, detune: -4 },
  ] as const;
  const humOscs = humVoices.map(({ wave, ratio, level, detune }) => {
    const osc = ctx.createOscillator();
    osc.type = wave;
    osc.detune.value = detune;
    const gain = ctx.createGain();
    gain.gain.value = level;
    osc.connect(gain).connect(humFilter);
    osc.start();
    return { osc, ratio };
  });

  const noiseLoop = (): AudioBufferSourceNode => {
    const source = ctx.createBufferSource();
    source.buffer = noiseBuffer(ctx);
    source.loop = true;
    source.start();
    return source;
  };

  const ventGain = ctx.createGain();
  ventGain.gain.value = 0;
  const ventFilter = ctx.createBiquadFilter();
  ventFilter.type = "bandpass";
  ventFilter.frequency.value = 700;
  ventFilter.Q.value = 0.4;
  noiseLoop().connect(ventFilter).connect(ventGain).connect(out);

  // PD rattle: noise chopped by a square LFO, heard through the hull on the effects bus.
  const rattleGain = ctx.createGain();
  rattleGain.gain.value = 0;
  const chopper = ctx.createGain();
  chopper.gain.value = 0.5;
  const lfo = ctx.createOscillator();
  lfo.type = "square";
  lfo.frequency.value = RATTLE_RATE;
  const lfoDepth = ctx.createGain();
  lfoDepth.gain.value = 0.5;
  lfo.connect(lfoDepth).connect(chopper.gain);
  lfo.start();
  noiseLoop().connect(chopper).connect(rattleGain).connect(hull);

  return {
    set(ambience) {
      const now = ctx.currentTime;
      for (const { osc, ratio } of humOscs) {
        osc.frequency.setTargetAtTime(ambience.humPitch * ratio, now, SMOOTHING);
      }
      humGain.gain.setTargetAtTime(ambience.humLevel * HUM_PEAK, now, SMOOTHING);
      ventGain.gain.setTargetAtTime(ambience.ventilation * VENT_PEAK, now, SMOOTHING * 2);
      rattleGain.gain.setTargetAtTime(ambience.pdFiring ? RATTLE_PEAK : 0, now, 0.03);
    },
  };
}
