/** Deterministic pseudo-random numbers (mulberry32). Never use Math.random in the engine. */
export interface Rng {
  /** Uniform in [0, 1). */
  readonly next: () => number;
  /** Uniform in [min, max). */
  readonly range: (min: number, max: number) => number;
}

export function createRng(seed: number): Rng {
  let state = seed >>> 0;
  const next = (): number => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return { next, range: (min, max) => min + (max - min) * next() };
}

/**
 * A stream for one named consumer (normally a system), derived from the engagement seed.
 * Independent streams mean adding randomness to one system doesn't shift another's outcomes.
 */
export function deriveRng(seed: number, name: string): Rng {
  let hash = 2166136261 ^ seed;
  for (let i = 0; i < name.length; i++) {
    hash = Math.imul(hash ^ name.charCodeAt(i), 16777619);
  }
  return createRng(hash >>> 0);
}
