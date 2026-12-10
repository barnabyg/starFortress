/**
 * The hull-hit scene (design doc §8.2, "major hit on us: interior camera; lights fail,
 * decompression, debris"). A procedural corridor inside our ship, low-poly like the hulls: a
 * camera looking down it when the round strikes, the wall tearing open on the side that was
 * hit, the lights dying to red emergency lamps and air, mist and loose panels streaming out
 * through the breach.
 *
 * Part of the lazily loaded renderer. Everything is built from flat-shaded primitives and
 * unlit emissive colours; the only texture is the glow the renderer passes in.
 */
import {
  AdditiveBlending,
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  CylinderGeometry,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  type PerspectiveCamera,
  PointLight,
  Points,
  PointsMaterial,
  ShapeGeometry,
  Shape,
  type Sprite,
  type Texture,
  Vector3,
} from "three";
import type { Arc } from "../engine/index.ts";
import { glowSprite } from "./models.ts";

/** Corridor size, metres: it runs from z = 0 (behind the camera) to z = -LENGTH. */
const LENGTH = 26;
const WIDTH = 3.2;
const HEIGHT = 2.8;
const FRAME_SPACING = 2;

/** Fractions of the shot: the round strikes, then the strip lights fail. */
export const IMPACT_AT = 0.14;
export const LIGHTS_OUT_AT = 0.34;

/** Where the camera stands (across the corridor from a side breach) and where it first looks. */
const eyeFor = (breach: Vector3): Vector3 =>
  new Vector3(breach.x === 0 ? 0.55 : -Math.sign(breach.x) * 0.95, 1.62, -1.2);
const DOWN_CORRIDOR = new Vector3(-0.2, 1.35, -LENGTH);

/** What the scene is doing at a point in the shot: pure, so it can be tested without WebGL. */
export interface HullHitState {
  /** Seconds since impact; negative before it. */
  sinceImpact: number;
  /** Strip-light level, 0 (dark) to 1: steady, flickering after the hit, then out. */
  stripLights: number;
  /** Red emergency lamp level, 0 to 1, pulsing once the strip lights start failing. */
  emergency: number;
  /** Camera shake amplitude, metres. */
  shake: number;
  /** How far the camera has swung from down the corridor towards the breach, 0 to 1. */
  turn: number;
}

const smooth = (x: number): number => {
  const t = Math.min(1, Math.max(0, x));
  return t * t * (3 - 2 * t);
};

/** The scene's timeline at `progress` (0 to 1) of a shot `duration` seconds long. */
export function hullHitState(progress: number, duration: number): HullHitState {
  const sinceImpact = (progress - IMPACT_AT) * duration;
  const hit = sinceImpact >= 0;
  let stripLights = 1;
  if (progress >= LIGHTS_OUT_AT) stripLights = 0;
  else if (hit) {
    // Stuttering on and off, fading as they go.
    const flicker = Math.sin(sinceImpact * 47) + Math.sin(sinceImpact * 113) > 0.3 ? 1 : 0.08;
    stripLights = flicker * (1 - (progress - IMPACT_AT) / (LIGHTS_OUT_AT - IMPACT_AT));
  }
  const emergency = hit ? (0.55 + 0.45 * Math.sin(sinceImpact * 6)) * smooth(sinceImpact * 2) : 0;
  return {
    sinceImpact,
    stripLights,
    emergency,
    shake: hit ? 0.22 * Math.exp(-sinceImpact * 2.2) : 0,
    turn: hit ? smooth((sinceImpact - 0.15) / 0.9) * 0.85 : 0,
  };
}

/** Where the round comes through: the side wall it struck, or the deckhead for bow and stern. */
export function breachPoint(arc: Arc): { position: Vector3; normal: Vector3 } {
  const z = -5.2;
  switch (arc) {
    case "port":
      return { position: new Vector3(-WIDTH / 2, 1.45, z), normal: new Vector3(1, 0, 0) };
    case "starboard":
      return { position: new Vector3(WIDTH / 2, 1.45, z), normal: new Vector3(-1, 0, 0) };
    case "bow":
    case "stern":
      return { position: new Vector3(0, HEIGHT, z - 1), normal: new Vector3(0, -1, 0) };
  }
}

interface Streamer {
  points: Points;
  /** Start positions, xyz per particle. */
  from: Float32Array;
  /** Seconds after impact each particle lets go, and how fast it goes. */
  delay: Float32Array;
  speed: Float32Array;
}

export interface Interior {
  root: Group;
  /** Pose the camera and animate everything for this frame. */
  update(camera: PerspectiveCamera, progress: number, duration: number, elapsed: number): void;
}

const standard = (color: number, metalness = 0.55, roughness = 0.7): MeshStandardMaterial =>
  new MeshStandardMaterial({ color, metalness, roughness, flatShading: true });

function box(
  parent: Group,
  material: MeshStandardMaterial | MeshBasicMaterial,
  size: [number, number, number],
  at: [number, number, number],
): Mesh {
  const mesh = new Mesh(new BoxGeometry(...size), material);
  mesh.position.set(...at);
  parent.add(mesh);
  return mesh;
}

/** A ragged hole: a jagged polygon `radius` across, in the XY plane. */
function raggedShape(radius: number, rng: () => number): Shape {
  const shape = new Shape();
  const points = 14;
  for (let i = 0; i < points; i++) {
    const angle = (i / points) * Math.PI * 2;
    const r = radius * (i % 2 === 0 ? 0.75 + rng() * 0.35 : 0.45 + rng() * 0.25);
    const x = Math.cos(angle) * r;
    const y = Math.sin(angle) * r * 0.8;
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  shape.closePath();
  return shape;
}

/** Particles scattered through the corridor that rush out through the breach after impact. */
function buildStreamer(
  count: number,
  color: number,
  size: number,
  opacity: number,
  rng: () => number,
): Streamer {
  const from = new Float32Array(count * 3);
  const delay = new Float32Array(count);
  const speed = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    from[i * 3] = (rng() - 0.5) * WIDTH * 0.9;
    from[i * 3 + 1] = 0.1 + rng() * (HEIGHT - 0.3);
    from[i * 3 + 2] = -1.5 - rng() * (LENGTH - 3);
    delay[i] = rng() * 0.8;
    speed[i] = 0.5 + rng() * 0.9;
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(from.slice(), 3));
  const points = new Points(
    geometry,
    new PointsMaterial({
      color,
      size,
      sizeAttenuation: true,
      transparent: true,
      opacity,
      depthWrite: false,
      blending: AdditiveBlending,
    }),
  );
  points.visible = false;
  return { points, from, delay, speed };
}

/** Move a streamer's particles towards `to`: slow at first, then sucked out. */
function updateStreamer(streamer: Streamer, to: Vector3, sinceImpact: number): void {
  const attribute = streamer.points.geometry.getAttribute("position") as BufferAttribute;
  const array = attribute.array as Float32Array;
  for (let i = 0; i < streamer.delay.length; i++) {
    const age = Math.max(0, sinceImpact - (streamer.delay[i] ?? 0));
    const pull = Math.min(1, (age * (streamer.speed[i] ?? 1)) ** 2 * 0.35);
    const x = streamer.from[i * 3] ?? 0;
    const y = streamer.from[i * 3 + 1] ?? 0;
    const z = streamer.from[i * 3 + 2] ?? 0;
    // Gone once it reaches the hole: park it out of sight inside the wall.
    const out = pull >= 1;
    array[i * 3] = out ? to.x * 3 : x + (to.x - x) * pull;
    array[i * 3 + 1] = out ? to.y : y + (to.y - y) * pull;
    array[i * 3 + 2] = out ? to.z : z + (to.z - z) * pull;
  }
  attribute.needsUpdate = true;
  streamer.points.visible = sinceImpact >= 0;
}

/**
 * Build the corridor for a hit on `arc`. `glow` is the renderer's orange glow texture (for the
 * impact flash and the burning rim of the breach); `rng` seeds the debris.
 */
export function buildInterior(arc: Arc, glow: Texture, rng: () => number): Interior {
  const root = new Group();
  root.name = "interior";

  // Shell: deck, deckhead and walls, darker plating with lighter frames standing proud of it.
  const wall = standard(0x3a414b);
  const deck = standard(0x24282e, 0.6, 0.85);
  const frame = standard(0x6b737e, 0.5, 0.55);
  const pipe = standard(0x7d6a4a, 0.6, 0.5);
  box(root, deck, [WIDTH, 0.1, LENGTH], [0, -0.05, -LENGTH / 2]);
  box(root, wall, [WIDTH, 0.1, LENGTH], [0, HEIGHT + 0.05, -LENGTH / 2]);
  box(root, wall, [0.1, HEIGHT, LENGTH], [-WIDTH / 2 - 0.05, HEIGHT / 2, -LENGTH / 2]);
  box(root, wall, [0.1, HEIGHT, LENGTH], [WIDTH / 2 + 0.05, HEIGHT / 2, -LENGTH / 2]);
  box(root, wall, [WIDTH, HEIGHT, 0.1], [0, HEIGHT / 2, -LENGTH - 0.05]);
  // Deck grating strip and two pipe runs along the deckhead.
  box(root, standard(0x4a5059, 0.7, 0.6), [1.1, 0.02, LENGTH], [0, 0.01, -LENGTH / 2]);
  for (const side of [-1, 1]) {
    const run = new Mesh(new CylinderGeometry(0.07, 0.07, LENGTH, 8), pipe);
    run.rotation.x = Math.PI / 2;
    run.position.set(side * (WIDTH / 2 - 0.22), HEIGHT - 0.25, -LENGTH / 2);
    root.add(run);
  }

  // Strip lights between the frames, and red emergency lamps on alternate frames.
  const strip = new MeshBasicMaterial({ color: 0xd8ecff });
  const lamp = new MeshBasicMaterial({ color: 0x401010 });
  const stripLights: PointLight[] = [];
  const emergencyLights: PointLight[] = [];
  for (let z = -1, i = 0; z > -LENGTH; z -= FRAME_SPACING, i++) {
    box(root, frame, [0.16, HEIGHT, 0.22], [-WIDTH / 2 + 0.08, HEIGHT / 2, z]);
    box(root, frame, [0.16, HEIGHT, 0.22], [WIDTH / 2 - 0.08, HEIGHT / 2, z]);
    box(root, frame, [WIDTH, 0.18, 0.22], [0, HEIGHT - 0.09, z]);
    box(root, strip, [0.9, 0.04, 0.5], [0, HEIGHT - 0.02, z - FRAME_SPACING / 2]);
    if (i % 2 === 0) {
      box(root, lamp, [0.08, 0.14, 0.1], [-WIDTH / 2 + 0.2, HEIGHT - 0.45, z]);
      box(root, lamp, [0.08, 0.14, 0.1], [WIDTH / 2 - 0.2, HEIGHT - 0.45, z]);
    }
    if (i % 4 === 0) {
      const light = new PointLight(0xcfe4ff, 0, 9, 1.6);
      light.position.set(0, HEIGHT - 0.3, z - FRAME_SPACING / 2);
      stripLights.push(light);
      const red = new PointLight(0xff2a1a, 0, 10, 1.4);
      red.position.set(0, HEIGHT - 0.5, z);
      emergencyLights.push(red);
      root.add(light, red);
    }
  }

  // The breach, hidden until the round strikes: a ragged black hole with stars beyond it,
  // a burning rim, and a flash of light.
  const breach = breachPoint(arc);
  const hole = new Group();
  hole.position.copy(breach.position).addScaledVector(breach.normal, 0.02);
  hole.lookAt(breach.position.clone().add(breach.normal));
  const holeRadius = 0.9;
  hole.add(
    new Mesh(
      new ShapeGeometry(raggedShape(holeRadius * 1.25, rng)),
      new MeshBasicMaterial({ color: 0xff7a2a }),
    ),
  );
  const space = new Mesh(
    new ShapeGeometry(raggedShape(holeRadius, rng)),
    new MeshBasicMaterial({ color: 0x000000 }),
  );
  space.position.z = 0.005;
  hole.add(space);
  const stars = new Float32Array(40 * 3);
  for (let i = 0; i < 40; i++) {
    const angle = rng() * Math.PI * 2;
    const r = Math.sqrt(rng()) * holeRadius * 0.4;
    stars.set([Math.cos(angle) * r, Math.sin(angle) * r * 0.8, 0.01], i * 3);
  }
  const starGeometry = new BufferGeometry();
  starGeometry.setAttribute("position", new BufferAttribute(stars, 3));
  hole.add(
    new Points(
      starGeometry,
      new PointsMaterial({ color: 0xc8d4ff, size: 1.6, sizeAttenuation: false }),
    ),
  );
  const rim: Sprite = glowSprite(glow, 3.2);
  rim.position.z = 0.1;
  hole.add(rim);
  hole.visible = false;
  root.add(hole);

  const flash: Sprite = glowSprite(glow, 1);
  flash.position.copy(breach.position).addScaledVector(breach.normal, 0.4);
  flash.visible = false;
  const fire = new PointLight(0xff8a3a, 0, 14, 1.5);
  fire.position.copy(breach.position).addScaledVector(breach.normal, 0.6);
  root.add(flash, fire);

  // Out through the hole: a white mist, bright sparks and dust, and loose panels.
  const outlet = breach.position.clone().addScaledVector(breach.normal, -0.3);
  const mist = buildStreamer(220, 0xb8c6d8, 0.12, 0.35, rng);
  const sparks = buildStreamer(90, 0xffb060, 0.05, 1, rng);
  root.add(mist.points, sparks.points);
  const panels: { mesh: Mesh; from: Vector3; spin: Vector3; delay: number }[] = [];
  for (let i = 0; i < 7; i++) {
    const mesh = box(
      root,
      i % 2 === 0 ? wall : frame,
      [0.25 + rng() * 0.4, 0.03, 0.2 + rng() * 0.35],
      [0, 0, 0],
    );
    const from = new Vector3(
      (rng() - 0.5) * WIDTH * 0.7,
      0.2 + rng() * 1.8,
      // Beyond the breach, so nothing tumbles past the lens on its way out.
      breach.position.z - 1 - rng() * 5,
    );
    mesh.position.copy(from);
    panels.push({
      mesh,
      from,
      spin: new Vector3(rng() * 6, rng() * 6, rng() * 6),
      delay: 0.1 + rng() * 0.5,
    });
  }

  const eye = eyeFor(breach.position);
  const look = new Vector3();
  return {
    root,
    update(camera, progress, duration, elapsed) {
      const state = hullHitState(progress, duration);
      const hit = state.sinceImpact >= 0;

      // Handheld: a slow sway, plus the jolt of the hit; then a swing towards the breach.
      const jolt = state.shake;
      camera.position
        .copy(eye)
        .add(
          new Vector3(
            Math.sin(elapsed * 1.3) * 0.02 + Math.sin(elapsed * 37) * jolt,
            Math.sin(elapsed * 0.9) * 0.015 + Math.sin(elapsed * 41 + 1) * jolt * 0.7,
            0,
          ),
        );
      look.copy(DOWN_CORRIDOR).lerp(breach.position, state.turn);
      camera.lookAt(look);
      camera.rotateZ(Math.sin(elapsed * 29) * jolt * 0.15);

      for (const light of stripLights) light.intensity = 14 * state.stripLights;
      const level = 0.06 + 0.94 * state.stripLights;
      strip.color.setRGB(0.85 * level, 0.93 * level, level);
      for (const light of emergencyLights) light.intensity = 10 * state.emergency;
      lamp.color.setRGB(0.25 + 0.75 * state.emergency, 0.06, 0.04);

      hole.visible = hit;
      const since = Math.max(0, state.sinceImpact);
      flash.visible = hit;
      flash.scale.setScalar(7 * Math.exp(-since * 2.5) + 0.5);
      flash.material.opacity = Math.exp(-since * 1.6);
      rim.material.opacity = 0.55 + 0.25 * Math.sin(elapsed * 17);
      fire.intensity = hit ? 4 + 60 * Math.exp(-since * 2.5) + Math.sin(elapsed * 23) * 1.5 : 0;

      updateStreamer(mist, outlet, state.sinceImpact);
      updateStreamer(sparks, outlet, state.sinceImpact * 1.6);
      for (const panel of panels) {
        const age = Math.max(0, state.sinceImpact - panel.delay);
        const pull = Math.min(1, (age * 0.9) ** 2);
        panel.mesh.position.copy(panel.from).lerp(outlet, pull);
        panel.mesh.rotation.set(panel.spin.x * age, panel.spin.y * age, panel.spin.z * age);
        panel.mesh.visible = pull < 1;
      }
    },
  };
}
