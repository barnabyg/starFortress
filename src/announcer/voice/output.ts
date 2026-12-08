/**
 * Where voice audio goes. By default clips play straight to the speakers at full volume. The
 * audio mixer (#14) calls `routeVoice` once at start-up to send voice through its voice bus
 * and to give speech synthesis the voice volume.
 */
export interface VoiceOutput {
  /** Audio context and node that voice clips connect to, after the intercom filter. */
  connect(): { context: AudioContext; destination: AudioNode };
  /**
   * Voice volume, 0 to 1, applied to speech-synthesis fallback lines, which browsers do not
   * let us route through Web Audio.
   */
  speechVolume(): number;
}

let shared: AudioContext | undefined;

const defaultOutput: VoiceOutput = {
  connect() {
    shared ??= new AudioContext();
    return { context: shared, destination: shared.destination };
  },
  speechVolume: () => 1,
};

let output: VoiceOutput = defaultOutput;

/** Send voice through another bus (the mixer's voice bus). */
export function routeVoice(next: VoiceOutput): void {
  output = next;
}

export function voiceOutput(): VoiceOutput {
  return output;
}
