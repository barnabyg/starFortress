/**
 * Procedural one-shot sounds in Web Audio: no audio assets. Each function schedules a sound
 * on `out` starting now and cleans its nodes up when they stop.
 */
import type { SoundId } from "./director.ts";
import { alarmTones, type AlarmClass, type AlarmTone } from "./tones.ts";

let noise: AudioBuffer | undefined;

/** One second of white noise, shared by every noise-based sound. */
export function noiseBuffer(ctx: BaseAudioContext): AudioBuffer {
  if (noise?.sampleRate === ctx.sampleRate) return noise;
  const buffer = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  noise = buffer;
  return buffer;
}

/** A gain node that rises to `peak` in `attack` s, then decays exponentially over `decay` s. */
function envelope(
  ctx: BaseAudioContext,
  out: AudioNode,
  start: number,
  peak: number,
  attack: number,
  decay: number,
): GainNode {
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.exponentialRampToValueAtTime(peak, start + attack);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + attack + decay);
  gain.connect(out);
  return gain;
}

function tone(
  ctx: BaseAudioContext,
  out: AudioNode,
  options: {
    wave: OscillatorType;
    from: number;
    to?: number;
    start: number;
    peak: number;
    attack?: number;
    decay: number;
  },
): void {
  const { wave, from, to, start, peak, attack = 0.004, decay } = options;
  const osc = ctx.createOscillator();
  osc.type = wave;
  osc.frequency.setValueAtTime(from, start);
  if (to !== undefined) osc.frequency.exponentialRampToValueAtTime(to, start + attack + decay);
  osc.connect(envelope(ctx, out, start, peak, attack, decay));
  osc.start(start);
  osc.stop(start + attack + decay + 0.05);
  osc.onended = () => {
    osc.disconnect();
  };
}

function burst(
  ctx: BaseAudioContext,
  out: AudioNode,
  options: {
    start: number;
    peak: number;
    decay: number;
    filter: BiquadFilterType;
    freq: number;
    q?: number;
  },
): void {
  const { start, peak, decay, filter, freq, q = 0.7 } = options;
  const source = ctx.createBufferSource();
  source.buffer = noiseBuffer(ctx);
  const biquad = ctx.createBiquadFilter();
  biquad.type = filter;
  biquad.frequency.value = freq;
  biquad.Q.value = q;
  source.connect(biquad).connect(envelope(ctx, out, start, peak, 0.002, decay));
  source.start(start, Math.random() * 0.5);
  source.stop(start + decay + 0.05);
  source.onended = () => {
    source.disconnect();
    biquad.disconnect();
  };
}

function playAlarm(ctx: BaseAudioContext, out: AudioNode, spec: AlarmTone): void {
  let t = ctx.currentTime;
  for (let r = 0; r < spec.repeats; r++) {
    for (const step of spec.steps) {
      const osc = ctx.createOscillator();
      osc.type = spec.wave;
      osc.frequency.setValueAtTime(step.freq, t);
      if (step.glideTo !== undefined)
        osc.frequency.linearRampToValueAtTime(step.glideTo, t + step.duration);
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0, t);
      gain.gain.linearRampToValueAtTime(0.22, t + 0.008);
      gain.gain.setValueAtTime(0.22, t + step.duration - 0.012);
      gain.gain.linearRampToValueAtTime(0, t + step.duration);
      osc.connect(gain).connect(out);
      osc.start(t);
      osc.stop(t + step.duration + 0.01);
      osc.onended = () => {
        osc.disconnect();
        gain.disconnect();
      };
      t += step.duration + step.gap;
    }
  }
}

const alarm =
  (alarmClass: AlarmClass) =>
  (ctx: BaseAudioContext, out: AudioNode): void => {
    playAlarm(ctx, out, alarmTones[alarmClass]);
  };

type Synth = (ctx: BaseAudioContext, out: AudioNode) => void;

/** Every one-shot sound, by id. */
export const synths: Record<SoundId, Synth> = {
  "alarm.incoming": alarm("incoming"),
  "alarm.fire": alarm("fire"),
  "alarm.breach": alarm("breach"),
  "alarm.containment": alarm("containment"),

  switch(ctx, out) {
    const t = ctx.currentTime;
    burst(ctx, out, { start: t, peak: 0.5, decay: 0.02, filter: "highpass", freq: 2200 });
    tone(ctx, out, { wave: "sine", from: 160, to: 90, start: t, peak: 0.5, decay: 0.07 });
  },
  coverLift(ctx, out) {
    const t = ctx.currentTime;
    burst(ctx, out, { start: t, peak: 0.35, decay: 0.012, filter: "bandpass", freq: 3200, q: 2 });
    tone(ctx, out, { wave: "triangle", from: 520, to: 880, start: t, peak: 0.12, decay: 0.09 });
  },
  coverClose(ctx, out) {
    const t = ctx.currentTime;
    tone(ctx, out, { wave: "triangle", from: 880, to: 480, start: t, peak: 0.12, decay: 0.08 });
    burst(ctx, out, {
      start: t + 0.08,
      peak: 0.45,
      decay: 0.02,
      filter: "bandpass",
      freq: 2400,
      q: 2,
    });
  },
  guardedThrow(ctx, out) {
    const t = ctx.currentTime;
    burst(ctx, out, { start: t, peak: 0.8, decay: 0.05, filter: "lowpass", freq: 1400 });
    tone(ctx, out, { wave: "sine", from: 95, to: 45, start: t, peak: 0.9, decay: 0.3 });
    tone(ctx, out, { wave: "square", from: 60, to: 40, start: t, peak: 0.08, decay: 0.15 });
  },
  slider(ctx, out) {
    burst(ctx, out, {
      start: ctx.currentTime,
      peak: 0.25,
      decay: 0.008,
      filter: "highpass",
      freq: 4000,
    });
  },

  pdBurst(ctx, out) {
    const t = ctx.currentTime;
    for (let i = 0; i < 5; i++) {
      burst(ctx, out, {
        start: t + i * 0.035,
        peak: 0.5,
        decay: 0.025,
        filter: "bandpass",
        freq: 900,
        q: 1.2,
      });
    }
  },
  hullHit(ctx, out) {
    const t = ctx.currentTime;
    tone(ctx, out, { wave: "sine", from: 70, to: 32, start: t, peak: 1, decay: 0.7 });
    burst(ctx, out, { start: t, peak: 0.8, decay: 0.45, filter: "lowpass", freq: 700 });
    // The hull creaks as the frame takes the load.
    tone(ctx, out, {
      wave: "sawtooth",
      from: 110,
      to: 78,
      start: t + 0.15,
      peak: 0.06,
      attack: 0.1,
      decay: 0.6,
    });
  },
  distantExplosion(ctx, out) {
    const t = ctx.currentTime;
    burst(ctx, out, { start: t, peak: 0.6, decay: 1.3, filter: "lowpass", freq: 320 });
    tone(ctx, out, { wave: "sine", from: 48, to: 30, start: t, peak: 0.4, attack: 0.03, decay: 1 });
  },

  /** Camera feed going live: a crackle of static, then a short monitor blip. */
  feedStatic(ctx, out) {
    const t = ctx.currentTime;
    for (let i = 0; i < 4; i++) {
      burst(ctx, out, {
        start: t + i * 0.045,
        peak: 0.3,
        decay: 0.05,
        filter: "bandpass",
        freq: 2600 + i * 700,
        q: 0.9,
      });
    }
    tone(ctx, out, { wave: "square", from: 1250, start: t + 0.2, peak: 0.06, decay: 0.09 });
  },
};
