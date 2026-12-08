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
  PerspectiveCamera,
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
import { frameShot, type Vec3 } from "./framing.ts";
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
  new MeshStandardMaterial({ color: 0x3a3f47, metalness: 0.6, roughness: 0.55, flatShading: true });

const panelLines = (geometry: BufferGeometry, color = 0x0d1014): LineSegments =>
  new LineSegments(new EdgesGeometry(geometry), new LineBasicMaterial({ color }));

/** Our battleship's dorsal armour: a long slab below the gameplay plane, plus a PD turret. */
function buildOwnHull(): { hull: Group; muzzle: Object3D } {
  const hull = new Group();
  const slab = new BoxGeometry(260, 60, 1_400, 6, 1, 24);
  const armour = new Mesh(slab, hullMaterial());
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
function buildEnemy(kind: string): Group {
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
    model.add(body, plume);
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
  const length = kind === "battleship" ? 600 : kind === "cruiser" ? 300 : 120;
  const geometry = new BoxGeometry(length * 0.18, length * 0.12, length, 2, 1, 8);
  const body = new Mesh(geometry, hullMaterial());
  model.add(body, panelLines(geometry));
  const ports = new MeshBasicMaterial({ color: 0xff7a3a });
  for (let i = -3; i <= 3; i++) {
    const port = new Mesh(new BoxGeometry(0.5, length * 0.01, length * 0.04), ports);
    port.position.set(length * 0.091, 0, (i * length) / 8);
    model.add(port);
  }
  if (kind === "battleship") {
    // Dorsal superstructure and a row of running lights the arrival shot switches on in turn.
    const tower = new BoxGeometry(length * 0.08, length * 0.08, length * 0.25);
    const superstructure = new Mesh(tower, hullMaterial());
    superstructure.position.set(0, length * 0.09, length * 0.1);
    model.add(superstructure, panelLines(tower));
    const lamp = new MeshBasicMaterial({ color: 0xff3a2a });
    for (let i = 0; i < RUNNING_LIGHTS; i++) {
      const light = new Mesh(new BoxGeometry(3, 3, 3), lamp);
      light.name = `running-light-${String(i)}`;
      light.position.set(0, length * 0.065, length * (0.45 - (0.9 * i) / (RUNNING_LIGHTS - 1)));
      model.add(light);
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
    const rng = seeded(Math.floor(next.time * 1_000) ^ next.entityIds.join().length);

    scene.add(new AmbientLight(0x404858, 1.2));
    const sun = new DirectionalLight(0xfff0e0, 2.2);
    sun.position.set(0.6, 0.8, 0.3);
    scene.add(sun, starfield);

    const own = buildOwnHull();
    ownHull = own.hull;
    muzzle = own.muzzle;
    scene.add(own.hull);

    const focus = toScene(next.focus);
    if (next.shot === "enemyDestroyed" && next.subjectKind !== "hornet") {
      const front = buildEnemy(next.subjectKind);
      const back = buildEnemy(next.subjectKind);
      front.scale.z = back.scale.z = 0.5;
      halves = [front, back];
      scene.add(front, back);
    } else {
      subject = buildEnemy(next.subjectKind);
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
      new RingGeometry(0.9, 1, 64),
      new MeshBasicMaterial({
        color: 0xffc070,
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
    // A capital arrival has a jump flash, not an explosion.
    if (next.shot === "capitalArrival") return;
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
        model = buildEnemy(contact.kind ?? (contact.sizeClass === "small" ? "hornet" : "frigate"));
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

  /** Capital arrival: a jump flash, the hull revealed, then running lights bow to stern. */
  const renderArrival = (progress: number, at: Vec2 | undefined): void => {
    if (!plan) return;
    const age = (progress - JUMP_AT) * plan.duration;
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
    if (flash) {
      if (at) flash.position.copy(toScene(at));
      flash.visible = age >= 0;
      flash.scale.setScalar(4_000 * Math.exp(-Math.max(0, age) * 2.5));
    }
    if (ring) {
      // The grav wake: a faint ripple spreading from the jump point.
      if (at) ring.position.copy(toScene(at));
      ring.visible = age >= 0;
      ring.scale.setScalar(200 + Math.max(0, age) * 900);
      (ring.material as MeshBasicMaterial).opacity = Math.max(0, 0.5 - Math.max(0, age) * 0.25);
    }
    const light = scene.getObjectByName("blast");
    if (light instanceof PointLight) {
      light.intensity = age >= 0 ? 2e6 * Math.exp(-age * 3) : 0;
      if (at) light.position.copy(toScene(at));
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
        const drift = Math.max(0, age) * 18;
        const [front, back] = halves;
        const along = inward.clone();
        front.position.copy(target).addScaledVector(along, -40 - drift);
        back.position.copy(target).addScaledVector(along, 40 + drift);
        front.lookAt(target);
        back.lookAt(target);
        front.rotateX(Math.max(0, age) * 0.12);
        back.rotateZ(-Math.max(0, age) * 0.1);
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

      const blast = Math.max(0, age);
      const big = plan.shot === "enemyDestroyed" && plan.subjectKind !== "hornet" ? 8 : 1;
      if (flash) {
        flash.visible = dead;
        flash.scale.setScalar((40 + 260 * Math.min(1, blast * 3)) * big * Math.exp(-blast * 1.2));
      }
      if (ring) {
        ring.visible = dead;
        ring.scale.setScalar((20 + blast * 140) * big);
        (ring.material as MeshBasicMaterial).opacity = Math.max(0, 0.8 - blast * 0.4);
      }
      const light = scene.getObjectByName("blast");
      if (light instanceof PointLight)
        light.intensity = dead ? 4e5 * big * Math.exp(-blast * 2) : 0;
      for (const burst of bursts) updateBurst(burst, dead ? blast : -1, blast / 2.5);

      syncNeighbours(snapshot, framing.target, plan.entityIds);
      composer.render();
    },

    dispose() {
      disposeTree(scene);
      flashTexture.dispose();
      engineTexture.dispose();
      composer.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
    },
  };
}
