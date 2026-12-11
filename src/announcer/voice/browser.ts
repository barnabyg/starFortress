/**
 * Browser adapters for voice playback: the clip library (whatever clips exist under
 * `src/assets/voice/`), a Web Audio clip player with the shared intercom filter, and browser
 * speech synthesis for lines whose clips don't exist yet.
 */
import type { Speaker, Urgency } from "../manifest.ts";
import { voiceOutput } from "./output.ts";
import {
  createVoicePlayback,
  type ClipPlayer,
  type SpeechPort,
  type VoicePlayback,
} from "./playback.ts";

/** Clips bundled by Vite, keyed by manifest path (`tactical/subject.cruiser.calm.1.ogg`). */
const library: Readonly<Record<string, string>> = Object.fromEntries(
  Object.entries(
    import.meta.glob<string>("../../assets/voice/**/*.ogg", {
      query: "?url",
      import: "default",
      eager: true,
    }),
  ).map(([file, url]) => [file.replace(/^.*\/assets\/voice\//, ""), url]),
);

/** Band-pass plus light saturation, so fragment joins sound like one intercom line. */
function intercomFilter(context: AudioContext, destination: AudioNode): AudioNode {
  const highpass = new BiquadFilterNode(context, { type: "highpass", frequency: 300 });
  const lowpass = new BiquadFilterNode(context, { type: "lowpass", frequency: 3400 });
  const curve = new Float32Array(1024);
  for (let i = 0; i < curve.length; i += 1) {
    const x = (i / (curve.length - 1)) * 2 - 1;
    curve[i] = Math.tanh(2 * x) / Math.tanh(2);
  }
  const saturation = new WaveShaperNode(context, { curve, oversample: "2x" });
  highpass.connect(lowpass).connect(saturation).connect(destination);
  return highpass;
}

function webAudioClips(): ClipPlayer {
  const buffers = new Map<string, Promise<AudioBuffer>>();
  let playing: AudioBufferSourceNode[] = [];
  let finish: (() => void) | undefined;

  const load = (context: AudioContext, url: string): Promise<AudioBuffer> => {
    let buffer = buffers.get(url);
    if (!buffer) {
      buffer = fetch(url)
        .then((response) => response.arrayBuffer())
        .then((data) => context.decodeAudioData(data));
      buffers.set(url, buffer);
    }
    return buffer;
  };

  const stop = (): void => {
    for (const source of playing) source.stop();
    playing = [];
    finish?.();
  };

  return {
    async play(urls) {
      stop();
      const { context, destination } = voiceOutput().connect();
      const decoded = await Promise.all(urls.map((url) => load(context, url)));
      const input = intercomFilter(context, destination);
      let at = context.currentTime + 0.02;
      playing = decoded.map((buffer) => {
        const source = new AudioBufferSourceNode(context, { buffer });
        source.connect(input);
        source.start(at);
        at += buffer.duration;
        return source;
      });
      const last = playing.at(-1);
      if (!last) return;
      await new Promise<void>((resolve) => {
        finish = resolve;
        last.onended = () => {
          resolve();
        };
      });
      finish = undefined;
    },
    stop,
  };
}

/** Voice character per officer, so roles are distinguishable even through synthesis. */
const SPEECH_VOICE: Readonly<Record<Speaker, { pitch: number; rate: number; voiceIndex: number }>> =
  {
    tactical: { pitch: 1.05, rate: 1.1, voiceIndex: 0 },
    damageControl: { pitch: 0.75, rate: 1.0, voiceIndex: 1 },
    helm: { pitch: 0.9, rate: 1.05, voiceIndex: 2 },
  };

/** Speaking-time estimate, used as a safety net when a browser never fires `end`. */
const estimateSeconds = (text: string): number => 1 + text.split(/\s+/).length / 2.5;

function browserSpeech(): SpeechPort {
  const synth = "speechSynthesis" in globalThis ? globalThis.speechSynthesis : undefined;
  let done: (() => void) | undefined;

  const cancel = (): void => {
    synth?.cancel();
    done?.();
  };

  return {
    speak(text: string, speaker: Speaker, urgency: Urgency) {
      cancel();
      return new Promise<void>((resolve) => {
        const timer = setTimeout(finish, estimateSeconds(text) * 1500);
        function finish(): void {
          clearTimeout(timer);
          if (done === finish) done = undefined;
          resolve();
        }
        done = finish;
        if (!synth) return;
        const character = SPEECH_VOICE[speaker];
        const utterance = new SpeechSynthesisUtterance(text);
        const english = synth.getVoices().filter((v) => v.lang.startsWith("en"));
        const voice = english[character.voiceIndex % Math.max(english.length, 1)];
        if (voice) utterance.voice = voice;
        utterance.pitch = character.pitch;
        utterance.rate = character.rate * (urgency === "urgent" ? 1.1 : 1);
        utterance.volume = voiceOutput().speechVolume();
        utterance.onend = finish;
        utterance.onerror = finish;
        synth.speak(utterance);
      });
    },
    cancel,
  };
}

/** Voice playback wired to the browser: bundled clips, Web Audio, speech synthesis. */
export function createBrowserVoice(): VoicePlayback {
  return createVoicePlayback({
    clipUrl: (path) => library[path],
    clips: webAudioClips(),
    speech: browserSpeech(),
  });
}
