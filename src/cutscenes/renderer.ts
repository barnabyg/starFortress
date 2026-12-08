/**
 * Three.js cut-scene renderer (ADR 0002). Plays a presentation plan against live snapshots:
 * procedural low-poly hulls with emissive detail, additive particles and bloom. Camera rules
 * live in `framing.ts`; this file only turns a `Framing` into pixels.
 *
 * Loaded lazily (dynamic import) so Three.js stays out of the main bundle. `createShotRenderer`
 * returns null when WebGL is unavailable; callers then show the scene's text without pictures.
 */
import {
  AdditiveBlending,
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Color,
  ConeGeometry,
  CylinderGeometry,
  EdgesGeometry,
  Group,
  LineBasicMaterial,
  LineSegments,
  Mesh,
  MeshStandardMaterial,
  OctahedronGeometry,
  HemisphereLight,
  PerspectiveCamera,
  RepeatWrapping,
  SRGBColorSpace,
  type Texture,
  PointLight,
  Points,
  PointsMaterial,
  RingGeometry,
  Scene,
  Sprite,
  SpriteMaterial,
  Vector2,
  Vector3,
  WebGLRenderer,
  AmbientLight,
  DirectionalLight,
  MeshBasicMaterial,
  DoubleSide,
  type Object3D,
} from "three";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import type { Snapshot, Vec2 } from "../engine/index.ts";
import { frameShot, subjectSize, type Vec3 } from "./framing.ts";
import type { PresentationPlan } from "./plan.ts";

export interface ShotRenderer {
  /** Start a new shot; replaces whatever was playing. */
  play(plan: PresentationPlan): void;
  /** Draw the current shot `elapsed` real seconds in, against the latest snapshot. */
  render(snapshot: Snapshot, elapsed: number): void;
  dispose(): void;
}

/** Fraction of the shot at which the subject dies (intercept detonation, hull break-up). */
const DEATH_AT = 0.3;
/** Running lights along a battleship's spine, lit bow to stern during its arrival. */
const RUNNING_LIGHTS = 8;
/** Capital arrival: the jump flash at this fraction of the shot, lights from `LIGHTS_FROM` on. */
const JUMP_AT = 0.08;
const LIGHTS_FROM = 0.35;
/** Contacts this close to the subject (metres) are drawn too: "five tracks remaining". */
const NEIGHBOUR_RANGE = 4_000;

/** Gameplay metres (+y north) and altitude to Three.js space (+y up, -z north). */
const toScene = (v: Vec2 | Vec3, lift = 0): Vector3 =>
  new Vector3(v.x, ("z" in v ? v.z : 0) + lift, -v.y);

/**
 * Hardware WebGL 2 only. A software rasteriser (SwiftShader, llvmpipe) would spend the CPU the
 * simulation and control room need, so it counts as unavailable and scenes play as text.
 */
function webglAvailable(): boolean {
  try {
    const probe = document.createElement("canvas");
    const gl = probe.getContext("webgl2", { failIfMajorPerformanceCaveat: true });
    gl?.getExtension("WEBGL_lose_context")?.loseContext();
    return gl !== null;
  } catch {
    return false;
  }
}

function glowTexture(inner: string): CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 64;
  const g = canvas.getContext("2d");
  if (g) {
    const gradient = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    gradient.addColorStop(0, inner);
    gradient.addColorStop(0.25, inner);
    gradient.addColorStop(1, "rgba(0,0,0,0)");
    g.fillStyle = gradient;
    g.fillRect(0, 0, 64, 64);
  }
  return new CanvasTexture(canvas);
}

/** Seeded so a replayed event looks the same. */
function seeded(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const hullMaterial = (): MeshStandardMaterial =>
  new MeshStandardMaterial({ color: 0x5a616c, metalness: 0.45, roughness: 0.6, flatShading: true });

/**
 * Hull plating for a warship, as in the mock-ups: grey panels with rows of lit ports. Two
 * textures from one layout: `map` (the plating) and `emissive` (only the lit ports, so bloom
 * picks them out at any distance).
 */
function platingTextures(): { map: CanvasTexture; emissive: CanvasTexture } {
  const rng = seeded(11);
  const size = 512;
  const plating = document.createElement("canvas");
  const lights = document.createElement("canvas");
  plating.width = plating.height = lights.width = lights.height = size;
  const p = plating.getContext("2d");
  const l = lights.getContext("2d");
  if (p && l) {
    p.fillStyle = "#6c737e";
    p.fillRect(0, 0, size, size);
    l.fillStyle = "#000";
    l.fillRect(0, 0, size, size);
    for (let i = 0; i < 260; i++) {
      const shade = 70 + Math.floor(rng() * 70);
      p.fillStyle = `rgb(${String(shade)},${String(shade + 2)},${String(shade + 5)})`;
      p.fillRect(rng() * size, rng() * size, 10 + rng() * 60, 4 + rng() * 14);
    }
    p.strokeStyle = "rgba(10,12,16,0.7)";
    for (let x = 0; x <= size; x += 64) p.strokeRect(x, 0, 64, size);
    for (let y = 0; y <= size; y += 32) p.strokeRect(0, y, size, 32);
    for (let i = 0; i < 70; i++) {
      const x = rng() * size;
      const y = rng() * size;
      const n = 3 + Math.floor(rng() * 6);
      l.fillStyle = rng() < 0.75 ? "#ff7a3a" : "#ff3a2a";
      for (let k = 0; k < n; k++) l.fillRect(x + k * 6, y, 3, 2);
    }
  }
  const map = new CanvasTexture(plating);
  map.colorSpace = SRGBColorSpace;
  const emissive = new CanvasTexture(lights);
  emissive.colorSpace = SRGBColorSpace;
  for (const texture of [map, emissive]) texture.wrapS = texture.wrapT = RepeatWrapping;
  return { map, emissive };
}

/** A plated hull material, the texture tiled to suit a hull `length` metres long. */
function platedMaterial(
  textures: { map: Texture; emissive: Texture },
  length: number,
): MeshStandardMaterial {
  const repeat = Math.max(1, length / 120);
  const map = textures.map.clone();
  const emissiveMap = textures.emissive.clone();
  for (const texture of [map, emissiveMap]) texture.repeat.set(repeat, Math.max(1, repeat / 4));
  return new MeshStandardMaterial({
    map,
    emissiveMap,
    emissive: 0xffffff,
    emissiveIntensity: 1.6,
    metalness: 0.35,
    roughness: 0.65,
    flatShading: true,
  });
}

const panelLines = (geometry: BufferGeometry, color = 0x0d1014): LineSegments =>
  new LineSegments(new EdgesGeometry(geometry), new LineBasicMaterial({ color }));

interface ModelKit {
  plating: { map: Texture; emissive: Texture };
  glow: { engine: Texture; red: Texture };
}

const glowSprite = (map: Texture, scale: number): Sprite => {
  const sprite = new Sprite(
    new SpriteMaterial({ map, blending: AdditiveBlending, depthWrite: false, transparent: true }),
  );
  sprite.scale.setScalar(scale);
  return sprite;
};

/** Our battleship's dorsal armour: a long slab below the gameplay plane, plus a PD turret. */
function buildOwnHull(kit: ModelKit): { hull: Group; muzzle: Object3D } {
  const hull = new Group();
  const slab = new BoxGeometry(260, 60, 1_400, 6, 1, 24);
  const armour = new Mesh(slab, platedMaterial(kit.plating, 1_400));
  armour.position.y = -60;
  const lines = panelLines(slab);
  lines.position.y = -60;
  hull.add(armour, lines);

  const turret = new Group();
  const base = new Mesh(new CylinderGeometry(9, 11, 6, 12), hullMaterial());
  turret.add(base);
  for (const side of [-2.5, 2.5]) {
    const barrel = new Mesh(new CylinderGeometry(1, 1, 16, 6), hullMaterial());
    barrel.rotation.x = Math.PI / 2.6;
    barrel.position.set(side, 6, -6);
    turret.add(barrel);
  }
  turret.position.set(40, -27, 30);
  hull.add(turret);
  const muzzle = new Group();
  muzzle.position.set(40, -18, 18);
  hull.add(muzzle);

  // Running lights along the spine.
  const lightMaterial = new MeshBasicMaterial({ color: 0xff4a3a });
  for (let z = -650; z <= 650; z += 130) {
    const lamp = new Mesh(new BoxGeometry(2, 1, 2), lightMaterial);
    lamp.position.set(-120, -29, z);
    hull.add(lamp);
  }
  return { hull, muzzle };
}

/** A procedural model for an enemy kind: emissive detail so bloom picks it out. */
function buildEnemy(kind: string, kit: ModelKit): Group {
  const model = new Group();
  if (kind === "missile") {
    const body = new Mesh(new ConeGeometry(0.8, 7, 8), hullMaterial());
    body.rotation.x = -Math.PI / 2;
    const plume = new Mesh(
      new ConeGeometry(0.7, 5, 8),
      new MeshBasicMaterial({ color: 0xffb070, transparent: true, opacity: 0.9 }),
    );
    plume.rotation.x = Math.PI / 2;
    plume.position.z = 5.5;
    const exhaust = glowSprite(kit.glow.engine, 16);
    exhaust.position.z = 8;
    model.add(body, plume, exhaust);
    return model;
  }
  if (kind === "hornet") {
    const geometry = new OctahedronGeometry(6, 0);
    const body = new Mesh(geometry, hullMaterial());
    body.scale.set(1.6, 0.5, 1);
    const eye = new Mesh(new BoxGeometry(2, 1, 2), new MeshBasicMaterial({ color: 0xff3b30 }));
    eye.position.z = -6;
    model.add(body, eye);
    return model;
  }
  // Ships: a wedge hull scaled by class, with a row of lit ports.
  const length = subjectSize(kind);
  const geometry = new BoxGeometry(length * 0.18, length * 0.12, length, 2, 1, 8);
  const body = new Mesh(geometry, platedMaterial(kit.plating, length));
  model.add(body, panelLines(geometry));
  // A tapered prow, so she reads as a ship rather than a box.
  const prow = new ConeGeometry(length * 0.11, length * 0.3, 4);
  const bow = new Mesh(prow, platedMaterial(kit.plating, length * 0.3));
  bow.rotation.set(Math.PI / 2, Math.PI / 4, 0);
  bow.scale.set(1, 1, 0.62);
  bow.position.z = length * 0.65;
  bow.name = "prow";
  model.add(bow);
  const ports = new MeshBasicMaterial({ color: 0xff7a3a });
  for (let i = -3; i <= 3; i++) {
    const port = new Mesh(new BoxGeometry(0.5, length * 0.01, length * 0.04), ports);
    port.position.set(length * 0.091, 0, (i * length) / 8);
    model.add(port);
  }
  if (kind === "battleship") {
    // Dorsal superstructure and a row of running lights the arrival shot switches on in turn.
    const tower = new BoxGeometry(length * 0.08, length * 0.08, length * 0.25);
    const superstructure = new Mesh(tower, platedMaterial(kit.plating, length * 0.25));
    superstructure.position.set(0, length * 0.09, length * 0.1);
    model.add(superstructure, panelLines(tower));
    // Running lights along both flanks, so the side facing the camera shows them.
    for (let i = 0; i < RUNNING_LIGHTS; i++) {
      const row = new Group();
      row.name = `running-light-${String(i)}`;
      for (const flank of [-1, 1]) {
        const light = glowSprite(kit.glow.red, length * 0.04);
        light.position.set(flank * length * 0.095, length * 0.03, 0);
        row.add(light);
      }
      row.position.z = length * (0.45 - (0.9 * i) / (RUNNING_LIGHTS - 1));
      model.add(row);
    }
  }
  return model;
}

interface Burst {
  points: Points;
  velocities: Float32Array;
  origin: Vector3;
}

function buildBurst(
  origin: Vector3,
  count: number,
  speed: number,
  color: number,
  rng: () => number,
): Burst {
  const positions = new Float32Array(count * 3);
  const velocities = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const theta = rng() * Math.PI * 2;
    const phi = Math.acos(2 * rng() - 1);
    const v = speed * (0.3 + rng() * 0.7);
    velocities[i * 3] = Math.sin(phi) * Math.cos(theta) * v;
    velocities[i * 3 + 1] = Math.cos(phi) * v;
    velocities[i * 3 + 2] = Math.sin(phi) * Math.sin(theta) * v;
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(positions, 3));
  const points = new Points(
    geometry,
    new PointsMaterial({
      color,
      size: 2.5,
      sizeAttenuation: false,
      transparent: true,
      blending: AdditiveBlending,
      depthWrite: false,
    }),
  );
  points.visible = false;
  return { points, velocities, origin };
}

function updateBurst(burst: Burst, age: number, fade: number): void {
  const attribute = burst.points.geometry.getAttribute("position") as BufferAttribute;
  const array = attribute.array as Float32Array;
  for (let i = 0; i < array.length; i += 3) {
    array[i] = burst.origin.x + (burst.velocities[i] ?? 0) * age;
    array[i + 1] = burst.origin.y + (burst.velocities[i + 1] ?? 0) * age;
    array[i + 2] = burst.origin.z + (burst.velocities[i + 2] ?? 0) * age;
  }
  attribute.needsUpdate = true;
  burst.points.visible = age >= 0;
  (burst.points.material as PointsMaterial).opacity = Math.max(0, 1 - fade);
}

function disposeTree(root: Object3D): void {
  root.traverse((node) => {
    if (node instanceof Mesh || node instanceof LineSegments || node instanceof Points) {
      (node.geometry as BufferGeometry).dispose();
      const materials: unknown = node.material;
      for (const material of Array.isArray(materials) ? materials : [materials]) {
        (material as { dispose?: () => void }).dispose?.();
      }
    }
    if (node instanceof Sprite) node.material.dispose();
  });
}

/** Create a renderer drawing into `canvas`, or null if WebGL is unavailable. */
export function createShotRenderer(canvas: HTMLCanvasElement): ShotRenderer | null {
  if (!webglAvailable()) return null;
  let renderer: WebGLRenderer;
  try {
    renderer = new WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: "high-performance",
      failIfMajorPerformanceCaveat: true,
    });
  } catch {
    return null;
  }
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setClearColor(new Color(0x000000));

  const camera = new PerspectiveCamera(38, 2.39, 1, 400_000);
  const composer = new EffectComposer(renderer);
  const bloom = new UnrealBloomPass(new Vector2(256, 256), 1.1, 0.6, 0.15);
  let scene = new Scene();
  composer.addPass(new RenderPass(scene, camera));
  composer.addPass(bloom);
  composer.addPass(new OutputPass());

  const flashTexture = glowTexture("rgba(255,240,200,1)");
  const engineTexture = glowTexture("rgba(255,170,90,1)");
  const redTexture = glowTexture("rgba(255,70,50,1)");
  const riftTexture = (() => {
    // A tall, thin tear of blue-white light: the jump rift.
    const canvas = document.createElement("canvas");
    canvas.width = 64;
    canvas.height = 512;
    const g = canvas.getContext("2d");
    if (g) {
      const across = g.createLinearGradient(0, 0, 64, 0);
      across.addColorStop(0, "rgba(60,110,255,0)");
      across.addColorStop(0.42, "rgba(120,170,255,0.8)");
      across.addColorStop(0.5, "rgba(235,245,255,1)");
      across.addColorStop(0.58, "rgba(120,170,255,0.8)");
      across.addColorStop(1, "rgba(60,110,255,0)");
      g.fillStyle = across;
      g.fillRect(0, 0, 64, 512);
      const along = g.createLinearGradient(0, 0, 0, 512);
      along.addColorStop(0, "rgba(0,0,0,1)");
      along.addColorStop(0.3, "rgba(0,0,0,0)");
      along.addColorStop(0.7, "rgba(0,0,0,0)");
      along.addColorStop(1, "rgba(0,0,0,1)");
      g.globalCompositeOperation = "destination-out";
      g.fillStyle = along;
      g.fillRect(0, 0, 64, 512);
    }
    return new CanvasTexture(canvas);
  })();
  const kit: ModelKit = {
    plating: platingTextures(),
    glow: { engine: engineTexture, red: redTexture },
  };
  const starfield = (() => {
    const rng = seeded(7);
    const count = 2_500;
    const positions = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      const theta = rng() * Math.PI * 2;
      const phi = Math.acos(2 * rng() - 1);
      positions[i * 3] = Math.sin(phi) * Math.cos(theta) * 150_000;
      positions[i * 3 + 1] = Math.cos(phi) * 150_000;
      positions[i * 3 + 2] = Math.sin(phi) * Math.sin(theta) * 150_000;
    }
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new BufferAttribute(positions, 3));
    return new Points(
      geometry,
      new PointsMaterial({ color: 0xc8d4ff, size: 1.4, sizeAttenuation: false }),
    );
  })();

  let plan: PresentationPlan | undefined;
  let subject: Group | undefined;
  let halves: [Group, Group] | undefined;
  let flash: Sprite | undefined;
  let ring: Mesh | undefined;
  let bursts: Burst[] = [];
  let tracers: LineSegments | undefined;
  let muzzle: Object3D | undefined;
  let ownHull: Group | undefined;
  let rift: Sprite | undefined;
  let breakGlows: Sprite[] = [];
  const neighbours = new Map<string, Group>();

  const buildScene = (next: PresentationPlan): void => {
    // The starfield is shared between shots; keep it out of the disposal.
    scene.remove(starfield);
    disposeTree(scene);
    scene = new Scene();
    (composer.passes[0] as RenderPass).scene = scene;
    neighbours.clear();
    bursts = [];
    subject = undefined;
    halves = undefined;
    tracers = undefined;
    rift = undefined;
    breakGlows = [];
    const rng = seeded(Math.floor(next.time * 1_000) ^ next.entityIds.join().length);

    scene.add(new AmbientLight(0x5a6478, 1.6));
    scene.add(new HemisphereLight(0x9fb4ff, 0x1a1410, 0.6));
    const sun = new DirectionalLight(0xfff0e0, 2.6);
    sun.position.set(0.6, 0.8, 0.3);
    // A cool rim light from behind picks out hull edges against the black.
    const rim = new DirectionalLight(0x7fa0ff, 0.9);
    rim.position.set(-0.5, 0.2, -0.8);
    scene.add(sun, rim, starfield);

    const own = buildOwnHull(kit);
    ownHull = own.hull;
    muzzle = own.muzzle;
    scene.add(own.hull);

    const focus = toScene(next.focus);
    if (next.shot === "enemyDestroyed" && next.subjectKind !== "hornet") {
      const front = buildEnemy(next.subjectKind, kit);
      const back = buildEnemy(next.subjectKind, kit);
      front.scale.z = back.scale.z = 0.5;
      // Only the forward half keeps the prow.
      const prow = back.getObjectByName("prow");
      if (prow) prow.visible = false;
      halves = [front, back];
      scene.add(front, back);
      // Fires at the broken ends once she breaks up.
      const length = subjectSize(next.subjectKind);
      for (const [half, end] of [
        [front, -1],
        [back, 1],
      ] as const) {
        const glow = glowSprite(engineTexture, length * 0.25);
        glow.position.z = end * length * 0.95;
        glow.visible = false;
        half.add(glow);
        breakGlows.push(glow);
      }
    } else {
      subject = buildEnemy(next.subjectKind, kit);
      scene.add(subject);
    }
    if (next.shot === "pdIntercept") {
      const geometry = new BufferGeometry();
      geometry.setAttribute("position", new BufferAttribute(new Float32Array(2 * 3 * 6), 3));
      tracers = new LineSegments(
        geometry,
        new LineBasicMaterial({ color: 0xffd27a, transparent: true, blending: AdditiveBlending }),
      );
      scene.add(tracers);
    }

    const scale = next.shot === "enemyDestroyed" && next.subjectKind !== "hornet" ? 8 : 1;
    const arrival = next.shot === "capitalArrival";
    flash = new Sprite(
      new SpriteMaterial({
        map: flashTexture,
        blending: AdditiveBlending,
        depthWrite: false,
        transparent: true,
      }),
    );
    flash.position.copy(focus);
    flash.visible = false;
    ring = new Mesh(
      new RingGeometry(0.96, 1, 128),
      new MeshBasicMaterial({
        color: arrival || scale > 1 ? 0x9cc0ff : 0xffc070,
        side: DoubleSide,
        transparent: true,
        blending: AdditiveBlending,
        depthWrite: false,
      }),
    );
    ring.position.copy(focus);
    ring.rotation.x = -Math.PI / 2.4;
    ring.visible = false;
    const light = new PointLight(0xffc080, 0, 0, 1.4);
    light.position.copy(focus);
    light.name = "blast";
    scene.add(flash, ring, light);
    // A capital arrival has a jump flash and a rift, not an explosion.
    if (arrival) {
      flash.material.color.set(0xcfe0ff);
      rift = new Sprite(
        new SpriteMaterial({
          map: riftTexture,
          blending: AdditiveBlending,
          depthWrite: false,
          transparent: true,
        }),
      );
      rift.visible = false;
      scene.add(rift);
      return;
    }
    bursts = [
      buildBurst(focus, 260, 90 * scale, 0xffc36a, rng),
      buildBurst(focus, 90, 30 * scale, 0xff6a2a, rng),
    ];
    for (const burst of bursts) scene.add(burst.points);
  };

  const syncNeighbours = (snapshot: Snapshot, centre: Vec2, skip: readonly string[]): void => {
    const seen = new Set<string>();
    for (const contact of snapshot.contacts) {
      if (skip.includes(contact.id) || !contact.detected) continue;
      if (
        Math.hypot(contact.position.x - centre.x, contact.position.y - centre.y) > NEIGHBOUR_RANGE
      ) {
        continue;
      }
      seen.add(contact.id);
      let model = neighbours.get(contact.id);
      if (!model) {
        // Unidentified contacts get a stand-in hull by size class.
        model = buildEnemy(
          contact.kind ?? (contact.sizeClass === "small" ? "hornet" : "frigate"),
          kit,
        );
        const glow = new Sprite(
          new SpriteMaterial({ map: engineTexture, blending: AdditiveBlending, depthWrite: false }),
        );
        glow.scale.setScalar(contact.kind === "missile" ? 14 : 24);
        model.add(glow);
        neighbours.set(contact.id, model);
        scene.add(model);
      }
      model.position.copy(toScene(contact.position));
      model.lookAt(toScene(snapshot.ship.position));
    }
    for (const [id, model] of neighbours) {
      if (seen.has(id)) continue;
      scene.remove(model);
      disposeTree(model);
      neighbours.delete(id);
    }
  };

  /** Where the rift sits for a ship arriving at `at`: beyond her, off one end. */
  const riftPoint = (at: Vec2, size: number): Vector3 => {
    const centre = toScene(at);
    const away = centre.clone().sub(camera.position).setY(0).normalize();
    const along = new Vector3(-away.z, 0, away.x);
    return centre.addScaledVector(away, size * 0.6).addScaledVector(along, -size * 0.55);
  };

  /** Capital arrival: a rift and jump flash, the hull revealed, then running lights bow to stern. */
  const renderArrival = (progress: number, at: Vec2 | undefined): void => {
    if (!plan) return;
    const age = (progress - JUMP_AT) * plan.duration;
    const size = subjectSize(plan.subjectKind);
    const shown = age >= 0;
    if (subject && at && ownHull) {
      subject.position.copy(toScene(at));
      // Broadside-on to us, as if she came out of the jump already turning to engage.
      subject.lookAt(ownHull.position);
      subject.rotateY(Math.PI / 2.4);
      subject.visible = age >= 0;
      for (let i = 0; i < RUNNING_LIGHTS; i++) {
        const lamp = subject.getObjectByName(`running-light-${String(i)}`);
        if (lamp) {
          lamp.visible = progress >= LIGHTS_FROM + ((1 - LIGHTS_FROM) * 0.8 * i) / RUNNING_LIGHTS;
        }
      }
    }
    // The rift she came through: behind her (from the camera's side) and off her bow.
    const riftAt = at && subject ? riftPoint(at, size) : undefined;
    const since = Math.max(0, age);
    if (rift && riftAt) {
      rift.position.copy(riftAt);
      rift.visible = shown;
      rift.scale.set(size * 0.16, size * 1.5 * Math.min(1, 0.35 + since * 2), 1);
      rift.material.opacity = Math.max(0.35, 1 - since * 0.25);
    }
    if (flash && riftAt) {
      flash.position.copy(riftAt);
      flash.visible = shown;
      flash.scale.setScalar(size * (0.4 + 2.2 * Math.exp(-since * 3)));
      flash.material.opacity = Math.max(0.25, Math.exp(-since * 1.5));
    }
    if (ring && riftAt) {
      // The grav wake: a pale ripple spreading from the rift, facing the camera.
      ring.position.copy(riftAt);
      ring.lookAt(camera.position);
      ring.rotateX(0.9);
      ring.visible = shown;
      ring.scale.setScalar(size * (0.3 + since * 0.35));
      (ring.material as MeshBasicMaterial).opacity = Math.max(0.12, 0.6 - since * 0.15);
    }
    const light = scene.getObjectByName("blast");
    if (light instanceof PointLight) {
      light.color.set(0xaac4ff);
      light.intensity = shown ? 6e5 * (0.3 + Math.exp(-since * 2)) : 0;
      if (riftAt) light.position.copy(riftAt);
    }
  };

  return {
    play(next) {
      plan = next;
      buildScene(next);
    },

    render(snapshot, elapsed) {
      if (!plan) return;
      const width = canvas.clientWidth;
      const height = canvas.clientHeight;
      if (width === 0 || height === 0) return;
      const size = renderer.getSize(new Vector2());
      if (size.x !== width || size.y !== height) {
        renderer.setSize(width, height, false);
        composer.setSize(width, height);
        camera.aspect = width / height;
        camera.updateProjectionMatrix();
      }

      const progress = Math.min(1, Math.max(0, elapsed / plan.duration));
      const framing = frameShot(plan, snapshot, progress);
      const target = toScene(framing.target);
      camera.position.copy(toScene(framing.camera));
      camera.lookAt(target);

      if (ownHull) {
        ownHull.position.copy(toScene(framing.ship.position));
        ownHull.rotation.y = -framing.ship.heading * (Math.PI / 180);
      }

      const main = framing.subjects[0];
      if (plan.shot === "capitalArrival") {
        renderArrival(progress, main?.position);
        syncNeighbours(snapshot, framing.target, plan.entityIds);
        composer.render();
        return;
      }
      const dead = progress >= DEATH_AT;
      const age = (progress - DEATH_AT) * plan.duration;
      const inward = new Vector3()
        .subVectors(toScene(framing.ship.position), target)
        .setY(0)
        .normalize();

      if (subject && main) {
        // Before it dies the subject is still closing on us along its track.
        const approach = plan.shot === "pdIntercept" ? (1 - progress / DEATH_AT) * 120 : 0;
        subject.position.copy(toScene(main.position)).addScaledVector(inward, -approach);
        subject.lookAt(target.clone().add(inward));
        subject.visible = !dead || main.alive;
      }
      if (halves) {
        // The two halves of her hull, broadside to us: joined until she dies, then drifting
        // apart and tumbling.
        const length = subjectSize(plan.subjectKind);
        const drift = Math.max(0, age) * length * 0.06;
        const [front, back] = halves;
        const axis = new Vector3(-inward.z, 0, inward.x);
        front.position.copy(target).addScaledVector(axis, length * 0.25 + drift);
        back.position.copy(target).addScaledVector(axis, -(length * 0.25 + drift));
        front.lookAt(front.position.clone().add(axis));
        back.lookAt(back.position.clone().add(axis));
        front.rotateX(Math.max(0, age) * 0.08);
        back.rotateZ(-Math.max(0, age) * 0.07);
        for (const glow of breakGlows) {
          glow.visible = dead;
          glow.material.opacity = Math.max(0.4, 1 - Math.max(0, age) * 0.2);
        }
      }
      if (tracers && muzzle) {
        const from = muzzle.getWorldPosition(new Vector3());
        const attribute = tracers.geometry.getAttribute("position") as BufferAttribute;
        const array = attribute.array as Float32Array;
        const to = subject ? subject.position : target;
        for (let i = 0; i < 6; i++) {
          // Short dashes streaming from the muzzle towards the missile.
          const phase = (elapsed * 3 + i / 6) % 1;
          const a = from.clone().lerp(to, phase);
          const b = from.clone().lerp(to, Math.min(1, phase + 0.06));
          array.set([a.x, a.y, a.z, b.x, b.y, b.z], i * 6);
        }
        attribute.needsUpdate = true;
        tracers.visible = !dead;
      }

      // Blast sized to what died: a missile's warhead, or a warship's reactor.
      const blast = Math.max(0, age);
      const blastSize =
        plan.shot === "pdIntercept" ? 100 : Math.max(subjectSize(plan.subjectKind), 30);
      if (flash) {
        flash.visible = dead;
        flash.scale.setScalar(
          blastSize * (0.15 + 0.35 * Math.min(1, blast * 4)) * Math.exp(-blast * 1.4),
        );
        flash.material.opacity = Math.exp(-blast * 0.8);
      }
      if (ring) {
        ring.visible = dead;
        ring.lookAt(camera.position);
        ring.rotateX(1.0);
        ring.scale.setScalar(blastSize * (0.2 + blast * 0.6));
        (ring.material as MeshBasicMaterial).opacity = Math.max(0, 0.6 - blast * 0.25);
      }
      // Enough to light nearby hull plating orange without bleaching it.
      const light = scene.getObjectByName("blast");
      if (light instanceof PointLight) {
        light.intensity = dead ? 25 * (blastSize * 0.6) ** 1.4 * Math.exp(-blast * 1.5) : 0;
      }
      for (const burst of bursts) updateBurst(burst, dead ? blast : -1, blast / 2.5);

      syncNeighbours(snapshot, framing.target, plan.entityIds);
      composer.render();
    },

    dispose() {
      disposeTree(scene);
      flashTexture.dispose();
      engineTexture.dispose();
      redTexture.dispose();
      riftTexture.dispose();
      kit.plating.map.dispose();
      kit.plating.emissive.dispose();
      composer.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
    },
  };
}
