/**
 * Procedural ship models for the cut-scenes (ADR 0002): low-poly hulls with guns, engines and
 * emissive detail so bloom picks them out, and no external art.
 *
 * Conventions: metres, +y up, bow along +z (so `lookAt` points a model's bow at its target).
 * Static parts are merged into one mesh per finish, so a battleship is a handful of draw calls.
 * Named parts the shots rely on:
 * - `prow`: the bow, hidden on the after half of a broken hull;
 * - `engines`: bells and drive glows, hidden on the forward half of a broken hull;
 * - `running-light-<n>`: a battleship's flank lights, lit bow to stern during her arrival.
 *
 * Building geometry needs no DOM or WebGL (only `platingTextures` draws to a canvas), so the
 * models are unit-testable.
 */
import {
  AdditiveBlending,
  BoxGeometry,
  type BufferGeometry,
  CanvasTexture,
  CircleGeometry,
  ConeGeometry,
  CylinderGeometry,
  EdgesGeometry,
  Euler,
  Group,
  LineBasicMaterial,
  LineSegments,
  type Material,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  type Object3D,
  Quaternion,
  RepeatWrapping,
  SphereGeometry,
  Sprite,
  SpriteMaterial,
  SRGBColorSpace,
  type Texture,
  Vector3,
} from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { subjectSize } from "./framing.ts";

/** Running lights along a battleship's flanks, lit bow to stern during her arrival. */
export const RUNNING_LIGHTS = 8;

/** Shared textures, made once per renderer. */
export interface ModelKit {
  plating: { map: Texture; emissive: Texture };
  /** Additive glow sprites: orange exhaust, red lamps, blue-white drive and beam light. */
  glow: { engine: Texture; red: Texture; drive: Texture };
}

/** Seeded so a replayed event looks the same. */
export function seeded(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Hull plating for a warship, as in the mock-ups: grey panels with rows of lit ports. Two
 * textures from one layout: `map` (the plating) and `emissive` (only the lit ports, so bloom
 * picks them out at any distance). Needs a DOM canvas.
 */
export function platingTextures(): { map: CanvasTexture; emissive: CanvasTexture } {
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

export const glowSprite = (map: Texture, scale: number): Sprite => {
  const sprite = new Sprite(
    new SpriteMaterial({ map, blending: AdditiveBlending, depthWrite: false, transparent: true }),
  );
  sprite.scale.setScalar(scale);
  return sprite;
};

/** Triangles drawn for a model's meshes (sprites and lines not counted). */
export function triangleCount(root: Object3D): number {
  let count = 0;
  root.traverse((node) => {
    if (node instanceof Mesh) {
      const geometry = node.geometry as BufferGeometry;
      count += (geometry.index?.count ?? geometry.getAttribute("position").count) / 3;
    }
  });
  return count;
}

// ---------------------------------------------------------------------------------------------
// Finishes and merged parts

/**
 * What a part is made of. `plated` is the textured hull; `armour` darker bands and panels;
 * `metal` turret housings and fittings, lighter than the hull so guns stand out against it;
 * `gun` barrels and bells; the rest are unlit emissive colours that bloom.
 */
type Finish =
  | "plated"
  | "armour"
  | "metal"
  | "gun"
  | "drive"
  | "exhaust"
  | "ports"
  | "window"
  | "lamp"
  | "beam";

function material(finish: Finish, kit: ModelKit): Material {
  const standard = (color: number, metalness: number, roughness: number): Material =>
    new MeshStandardMaterial({ color, metalness, roughness, flatShading: true });
  switch (finish) {
    case "plated":
      return new MeshStandardMaterial({
        map: kit.plating.map,
        emissiveMap: kit.plating.emissive,
        emissive: 0xffffff,
        emissiveIntensity: 1.6,
        metalness: 0.35,
        roughness: 0.65,
        flatShading: true,
      });
    case "armour":
      return standard(0x3c424b, 0.5, 0.6);
    case "metal":
      return standard(0x8d949f, 0.45, 0.5);
    case "gun":
      return standard(0x5a616c, 0.6, 0.45);
    case "drive":
      return new MeshBasicMaterial({ color: 0xcfe8ff });
    case "exhaust":
      return new MeshBasicMaterial({ color: 0xffc080 });
    case "ports":
      return new MeshBasicMaterial({ color: 0xff7a3a });
    case "window":
      return new MeshBasicMaterial({ color: 0xffd9a0 });
    case "lamp":
      return new MeshBasicMaterial({ color: 0xff3b30 });
    case "beam":
      return new MeshBasicMaterial({ color: 0x8fe6ff });
  }
}

/**
 * Plating UVs projected from model space (each face from its dominant axis), so panels and lit
 * ports keep one scale across every part: `tile` metres per texture repeat.
 */
function projectUVs(geometry: BufferGeometry, tile: number): void {
  const position = geometry.getAttribute("position");
  const normal = geometry.getAttribute("normal");
  const uv = geometry.getAttribute("uv");
  for (let i = 0; i < position.count; i++) {
    const nx = Math.abs(normal.getX(i));
    const ny = Math.abs(normal.getY(i));
    const nz = Math.abs(normal.getZ(i));
    const x = position.getX(i);
    const y = position.getY(i);
    const z = position.getZ(i);
    if (nx >= ny && nx >= nz) uv.setXY(i, z / tile, y / tile);
    else if (ny >= nz) uv.setXY(i, z / tile, x / tile);
    else uv.setXY(i, x / tile, y / tile);
  }
  uv.needsUpdate = true;
}

/** Collects transformed geometry by finish, then merges each finish into one mesh. */
interface Parts {
  add(finish: Finish, geometry: BufferGeometry, frame: Matrix4): void;
  /** Merge into `group` (plating gets panel lines along its hard edges) and return it. */
  into(group: Group): Group;
}

function parts(kit: ModelKit, tile: number): Parts {
  const bins = new Map<Finish, BufferGeometry[]>();
  return {
    add(finish, geometry, frame) {
      geometry.applyMatrix4(frame);
      const bin = bins.get(finish);
      if (bin) bin.push(geometry);
      else bins.set(finish, [geometry]);
    },
    into(group) {
      for (const [finish, list] of bins) {
        const merged = mergeGeometries(list);
        for (const geometry of list) geometry.dispose();
        group.add(new Mesh(merged, material(finish, kit)));
        if (finish === "plated") {
          projectUVs(merged, tile);
          group.add(
            new LineSegments(
              new EdgesGeometry(merged, 25),
              new LineBasicMaterial({ color: 0x0d1014 }),
            ),
          );
        }
      }
      bins.clear();
      return group;
    },
  };
}

type V3 = readonly [number, number, number];
const NONE: V3 = [0, 0, 0];
const ONE: V3 = [1, 1, 1];

/** A transform: `at`, rotated by Euler `rot` (XYZ), scaled, optionally inside `parent`. */
function place(at: V3, rot: V3 = NONE, scale: V3 = ONE, parent?: Matrix4): Matrix4 {
  const local = new Matrix4().compose(
    new Vector3(...at),
    new Quaternion().setFromEuler(new Euler(...rot)),
    new Vector3(...scale),
  );
  return parent ? parent.clone().multiply(local) : local;
}

const box = (w: number, h: number, d: number): BufferGeometry => new BoxGeometry(w, h, d);

/** A cylinder of radius `r` and length `length` along z, centred on the origin. */
const rod = (r: number, length: number, segments = 8): BufferGeometry =>
  new CylinderGeometry(r, r, length, segments).rotateX(Math.PI / 2);

/** A box narrowing towards +z: its forward face is `front` as wide and `frontY` as tall. */
function wedge(
  w: number,
  h: number,
  d: number,
  front: number,
  frontY = 1,
  segments: V3 = ONE,
): BufferGeometry {
  const geometry = new BoxGeometry(w, h, d, ...segments);
  const position = geometry.getAttribute("position");
  for (let i = 0; i < position.count; i++) {
    const t = position.getZ(i) / d + 0.5;
    position.setX(i, position.getX(i) * (1 + (front - 1) * t));
    position.setY(i, position.getY(i) * (1 + (frontY - 1) * t));
  }
  geometry.computeVertexNormals();
  return geometry;
}

/** A four-sided point along +z whose base (at z = -length/2) is 2·halfWidth by 2·halfHeight. */
const pyramid = (halfWidth: number, halfHeight: number, length: number): BufferGeometry =>
  new ConeGeometry(Math.SQRT2, length, 4)
    .rotateY(Math.PI / 4)
    .rotateX(Math.PI / 2)
    .scale(halfWidth, halfHeight, 1);

/** A hull section: a wedge from `from` (stern) to `to` (bow) on z, centred on `y`. */
interface Section {
  width: number;
  height: number;
  from: number;
  to: number;
  front: number;
  frontY?: number;
  y?: number;
}

const sectionScale = (s: Section, z: number, end: number): number =>
  1 + (end - 1) * Math.min(1, Math.max(0, (z - s.from) / (s.to - s.from)));
const halfWidth = (s: Section, z: number): number => (s.width / 2) * sectionScale(s, z, s.front);
const top = (s: Section, z: number): number =>
  (s.y ?? 0) + (s.height / 2) * sectionScale(s, z, s.frontY ?? 1);
const bottom = (s: Section, z: number): number => 2 * (s.y ?? 0) - top(s, z);

function addSection(p: Parts, s: Section, finish: Finish = "plated"): void {
  const length = s.to - s.from;
  p.add(
    finish,
    wedge(s.width, s.height, length, s.front, s.frontY ?? 1, [2, 1, 6]),
    place([0, s.y ?? 0, (s.from + s.to) / 2]),
  );
}

/** A pointed prow on the forward face of `s`, `length` long. */
function addProw(p: Parts, s: Section, length: number): void {
  const hh = (s.height / 2) * (s.frontY ?? 1);
  p.add(
    "plated",
    pyramid((s.width / 2) * s.front, hh, length),
    place([0, s.y ?? 0, s.to + length / 2]),
  );
}

/** An armour band around `s` at `z`, `depth` long. */
function addBand(p: Parts, s: Section, z: number, depth: number): void {
  const w = halfWidth(s, z) * 2 * 1.06;
  const h = (top(s, z) - bottom(s, z)) * 1.08;
  p.add("armour", box(w, h, depth), place([0, s.y ?? 0, z]));
}

/** Rows of lit ports along both flanks of `s`, `lift` above its centre line. */
function addPorts(p: Parts, s: Section, count: number, size: number, lift = 0): void {
  for (let i = 0; i < count; i++) {
    const z = s.from + ((s.to - s.from) * (i + 0.5)) / count;
    for (const flank of [-1, 1]) {
      p.add(
        "ports",
        box(size * 0.1, size * 0.14, size * 0.7),
        place([flank * (halfWidth(s, z) + size * 0.03), (s.y ?? 0) + lift, z]),
      );
    }
  }
}

interface TurretSpec {
  /** Where the turret's base sits, on the deck surface. */
  at: V3;
  /** Roughly the turret's footprint, metres. */
  size: number;
  barrels: number;
  /** Turn from facing the bow (+z), radians. */
  yaw?: number;
  /** Barrel elevation, radians. */
  pitch?: number;
  /** Roll about the bow axis, radians: π hangs it under the hull, ∓π/2 on a flank. */
  roll?: number;
  /** Barrel length as a multiple of `size`. */
  reach?: number;
}

/** A gun turret: a ring base, a sloped housing, barrels with muzzle brakes. Returns the muzzle. */
function addTurret(p: Parts, spec: TurretSpec): Vector3 {
  const s = spec.size;
  // Roll onto its deck (top, keel or flank) first, then turn about the deck's normal.
  const frame = place(NONE, [0, spec.yaw ?? 0, 0], ONE, place(spec.at, [0, 0, spec.roll ?? 0]));
  p.add(
    "gun",
    new CylinderGeometry(0.55 * s, 0.68 * s, 0.22 * s, 10),
    place([0, 0.11 * s, 0], NONE, ONE, frame),
  );
  p.add(
    "metal",
    wedge(0.95 * s, 0.42 * s, 1.0 * s, 0.7, 0.75),
    place([0, 0.43 * s, -0.05 * s], NONE, ONE, frame),
  );
  const trunnion = place([0, 0.45 * s, 0.35 * s], [-(spec.pitch ?? 0), 0, 0], ONE, frame);
  const reach = s * (spec.reach ?? 1.35);
  for (let i = 0; i < spec.barrels; i++) {
    const x = (i - (spec.barrels - 1) / 2) * 0.26 * s;
    p.add("gun", rod(0.09 * s, reach, 6), place([x, 0, reach / 2], NONE, ONE, trunnion));
    p.add("gun", rod(0.13 * s, 0.18 * s, 6), place([x, 0, reach - 0.09 * s], NONE, ONE, trunnion));
  }
  return new Vector3(0, 0, reach).applyMatrix4(trunnion);
}

/**
 * A sponson: a turret on the flank of `s` (side -1 port, +1 starboard), barrels angled
 * forward and up along the hull so they read side-on.
 */
function addSponson(p: Parts, s: Section, side: number, z: number, y: number, size: number): void {
  addTurret(p, {
    at: [side * halfWidth(s, z), (s.y ?? 0) + y, z],
    size,
    barrels: 2,
    roll: -side * (Math.PI / 2),
    yaw: -side * 0.3,
    pitch: 0.25,
  });
}

interface EngineSpec {
  /** Centre of the bell's forward (narrow) end; the bell flares aft, towards -z. */
  at: V3;
  r: number;
  hot: "drive" | "exhaust";
  glow: Texture;
  /** Glow sprite size as a multiple of `r`. */
  glowScale: number;
}

/** An engine bell: a metal cone, a hot rim and nozzle, and a glow sprite behind it. */
function addEngine(p: Parts, glows: Group, e: EngineSpec): void {
  const [x, y, z] = e.at;
  const length = 1.1 * e.r;
  p.add(
    "gun",
    new CylinderGeometry(0.7 * e.r, e.r, length, 12).rotateX(Math.PI / 2),
    place([x, y, z - length / 2]),
  );
  p.add(
    e.hot,
    new CylinderGeometry(1.05 * e.r, 1.05 * e.r, 0.18 * e.r, 12, 1, true).rotateX(Math.PI / 2),
    place([x, y, z - length + 0.09 * e.r]),
  );
  p.add(
    e.hot,
    new CircleGeometry(0.88 * e.r, 12).rotateY(Math.PI),
    place([x, y, z - length - 0.02 * e.r]),
  );
  const sprite = glowSprite(e.glow, e.r * e.glowScale);
  sprite.position.set(x, y, z - length - 0.9 * e.r);
  glows.add(sprite);
}

/** A mast with crossbars and a red lamp on top, standing on `at`. */
function addMast(p: Parts, at: V3, height: number): void {
  const [x, y, z] = at;
  const r = height * 0.03;
  p.add("gun", new CylinderGeometry(r * 0.6, r, height, 6), place([x, y + height / 2, z]));
  for (const k of [0.55, 0.8])
    p.add("gun", box(height * 0.4 * (1.2 - k), r, r), place([x, y + height * k, z]));
  p.add("lamp", box(r * 3, r * 3, r * 3), place([x, y + height + r, z]));
}

/** A sensor dish on a short mast, its face tilted up and out to `side`. */
function addDish(p: Parts, at: V3, r: number, side: number): void {
  const [x, y, z] = at;
  p.add("gun", new CylinderGeometry(r * 0.08, r * 0.1, r * 1.2, 6), place([x, y + r * 0.6, z]));
  p.add(
    "metal",
    new ConeGeometry(r, r * 0.35, 12),
    place([x, y + r * 1.3, z], [0, 0, -side * 0.7]),
  );
}

/** A ship's part groups: body, bow (`prow`) and engines (`engines`), merged on `finish`. */
function shipParts(kit: ModelKit, tile: number) {
  const body = parts(kit, tile);
  const bow = parts(kit, tile);
  const aft = parts(kit, tile);
  const engines = new Group();
  engines.name = "engines";
  const prow = new Group();
  prow.name = "prow";
  const finish = (model: Group): Group => {
    body.into(model);
    model.add(bow.into(prow), aft.into(engines));
    return model;
  };
  return { body, bow, aft, engines, prow, finish };
}

// ---------------------------------------------------------------------------------------------
// Enemy kinds

/** Frigate: a wedge with armour bands, missile racks, a bridge block and two engines. */
function frigate(kit: ModelKit): Group {
  const L = subjectSize("frigate");
  const model = new Group();
  const { body, bow, aft, finish, engines } = shipParts(kit, 50);
  const hull: Section = {
    width: 0.2 * L,
    height: 0.11 * L,
    from: -0.47 * L,
    to: 0.31 * L,
    front: 0.5,
    frontY: 0.8,
  };
  addSection(body, hull);
  addSection(body, {
    width: 0.09 * L,
    height: 0.05 * L,
    from: -0.38 * L,
    to: 0.2 * L,
    front: 0.5,
    y: -0.065 * L,
  });
  addProw(bow, hull, 0.24 * L);
  for (const z of [-0.36, -0.13, 0.1]) addBand(body, hull, z * L, 0.03 * L);
  addPorts(body, hull, 6, 0.04 * L);

  // Missile racks either side of the spine, angled up, their tube mouths lit.
  for (const side of [-1, 1]) {
    const z = 0.0;
    const rack = place([side * 0.05 * L, top(hull, z) + 0.022 * L, z], [-0.18, 0, 0]);
    body.add("metal", box(0.06 * L, 0.04 * L, 0.15 * L), rack);
    for (const tx of [-0.015, 0.015]) {
      for (const ty of [-0.009, 0.009]) {
        body.add(
          "gun",
          rod(0.009 * L, 0.03 * L),
          place([tx * L, ty * L, 0.08 * L], NONE, ONE, rack),
        );
        body.add(
          "lamp",
          new CircleGeometry(0.006 * L, 8),
          place([tx * L, ty * L, 0.0955 * L], NONE, ONE, rack),
        );
      }
    }
  }
  // Bridge block aft, with a lit window strip and a mast.
  const bridgeZ = -0.27 * L;
  const deck = top(hull, bridgeZ);
  body.add(
    "plated",
    wedge(0.09 * L, 0.05 * L, 0.11 * L, 0.75, 0.8),
    place([0, deck + 0.025 * L, bridgeZ]),
  );
  body.add(
    "window",
    box(0.07 * L, 0.007 * L, 0.004 * L),
    place([0, deck + 0.035 * L, bridgeZ + 0.056 * L]),
  );
  addMast(body, [0, deck + 0.05 * L, bridgeZ - 0.02 * L], 0.08 * L);
  // A twin gun forward of the racks.
  addTurret(body, {
    at: [0, top(hull, 0.17 * L), 0.17 * L],
    size: 0.085 * L,
    barrels: 2,
    pitch: 0.08,
    reach: 1.6,
  });

  for (const side of [-1, 1]) {
    addEngine(aft, engines, {
      at: [side * 0.05 * L, 0, hull.from],
      r: 0.035 * L,
      hot: "drive",
      glow: kit.glow.drive,
      glowScale: 5,
    });
  }
  return finish(model);
}

/** Cruiser: a long hull with dorsal and ventral beam emitters, turrets, four engines, a mast. */
function cruiser(kit: ModelKit): Group {
  const L = subjectSize("cruiser");
  const model = new Group();
  const { body, bow, aft, finish, engines, prow } = shipParts(kit, 70);
  const hull: Section = {
    width: 0.14 * L,
    height: 0.09 * L,
    from: -0.46 * L,
    to: 0.36 * L,
    front: 0.55,
    frontY: 0.8,
  };
  const keel: Section = {
    width: 0.07 * L,
    height: 0.04 * L,
    from: -0.34 * L,
    to: 0.16 * L,
    front: 0.6,
    y: -0.06 * L,
  };
  addSection(body, hull);
  addSection(body, keel);
  addProw(bow, hull, 0.26 * L);
  for (const z of [-0.4, -0.02, 0.24]) addBand(body, hull, z * L, 0.02 * L);
  addPorts(body, hull, 8, 0.035 * L);

  // Stepped dorsal superstructure amidships, the bridge on top with a mast.
  const deck = top(hull, -0.14 * L);
  const tierY = deck + 0.02 * L;
  addSection(body, {
    width: 0.09 * L,
    height: 0.04 * L,
    from: -0.33 * L,
    to: 0.03 * L,
    front: 0.7,
    y: tierY,
  });
  const bridgeY = tierY + 0.02 * L + 0.017 * L;
  body.add("plated", wedge(0.06 * L, 0.034 * L, 0.13 * L, 0.8), place([0, bridgeY, -0.2 * L]));
  body.add(
    "window",
    box(0.052 * L, 0.005 * L, 0.003 * L),
    place([0, bridgeY + 0.006 * L, -0.135 * L]),
  );
  addMast(body, [0, bridgeY + 0.017 * L, -0.23 * L], 0.1 * L);

  // Beam emitters along the forward spine and keel: barrel, focusing rings, a glowing tip.
  // Part of the bow, so the after half of a broken hull doesn't show them.
  for (const dir of [1, -1]) {
    const z0 = 0.06 * L;
    const z1 = 0.36 * L;
    const base = dir > 0 ? top(hull, 0.2 * L) : bottom(hull, 0.2 * L);
    const y = base + dir * 0.02 * L;
    bow.add(
      "metal",
      box(0.035 * L, 0.02 * L, 0.26 * L),
      place([0, base + dir * 0.008 * L, 0.18 * L]),
    );
    bow.add("gun", rod(0.012 * L, z1 - z0), place([0, y, (z0 + z1) / 2]));
    for (const z of [0.12, 0.2, 0.28])
      bow.add("metal", rod(0.02 * L, 0.014 * L), place([0, y, z * L]));
    bow.add("beam", rod(0.016 * L, 0.024 * L), place([0, y, z1 + 0.012 * L]));
    const glow = glowSprite(kit.glow.drive, 0.045 * L);
    glow.position.set(0, y, z1 + 0.026 * L);
    prow.add(glow);
  }
  // Turrets: one each side of the superstructure, two sponsons on each flank, one aft on the
  // spine, one under the keel.
  for (const side of [-1, 1]) {
    addTurret(body, {
      at: [side * 0.042 * L, top(hull, -0.05 * L), -0.05 * L],
      size: 0.04 * L,
      barrels: 2,
      yaw: side * 0.5,
    });
    addSponson(body, hull, side, 0.12 * L, -0.01 * L, 0.035 * L);
    addSponson(body, hull, side, -0.3 * L, -0.01 * L, 0.035 * L);
  }
  addTurret(body, {
    at: [0, top(hull, -0.4 * L), -0.4 * L],
    size: 0.045 * L,
    barrels: 2,
    yaw: Math.PI,
  });
  addTurret(body, {
    at: [0, bottom(keel, -0.2 * L), -0.2 * L],
    size: 0.04 * L,
    barrels: 2,
    roll: Math.PI,
  });

  for (const x of [-0.03, 0.03]) {
    for (const y of [-0.022, 0.022]) {
      addEngine(aft, engines, {
        at: [x * L, y * L, hull.from],
        r: 0.021 * L,
        hot: "drive",
        glow: kit.glow.drive,
        glowScale: 5,
      });
    }
  }
  return finish(model);
}

/** Battleship: layered hull, spine turrets, a bow main gun, bridge tower, a big engine block. */
function battleship(kit: ModelKit): Group {
  const L = subjectSize("battleship");
  const model = new Group();
  const { body, bow, aft, finish, engines } = shipParts(kit, 140);
  const hull: Section = {
    width: 0.2 * L,
    height: 0.075 * L,
    from: -0.47 * L,
    to: 0.37 * L,
    front: 0.55,
  };
  const deck = hull.height / 2;
  const tier: Section = {
    width: 0.13 * L,
    height: 0.04 * L,
    from: -0.41 * L,
    to: 0.21 * L,
    front: 0.6,
    y: deck + 0.02 * L,
  };
  const keelY = -deck - 0.02 * L;
  const keel: Section = {
    width: 0.1 * L,
    height: 0.04 * L,
    from: -0.42 * L,
    to: 0.22 * L,
    front: 0.6,
    y: keelY,
  };
  addSection(body, hull);
  addSection(body, tier);
  addSection(body, keel);
  addProw(bow, hull, 0.34 * L);
  for (const z of [-0.3, 0.05]) addBand(body, hull, z * L, 0.015 * L);
  addPorts(body, hull, 10, 0.03 * L, 0.012 * L);

  // Bridge tower amidships: a tower, the bridge with lit windows, a mast and sensor dishes.
  const tierTop = deck + 0.04 * L;
  const towerZ = -0.16 * L;
  body.add(
    "plated",
    wedge(0.06 * L, 0.07 * L, 0.13 * L, 0.8, 0.9),
    place([0, tierTop + 0.035 * L, towerZ]),
  );
  const bridgeY = tierTop + 0.07 * L + 0.011 * L;
  body.add(
    "plated",
    wedge(0.09 * L, 0.022 * L, 0.05 * L, 0.85),
    place([0, bridgeY, towerZ + 0.03 * L]),
  );
  body.add(
    "window",
    box(0.08 * L, 0.004 * L, 0.002 * L),
    place([0, bridgeY + 0.003 * L, towerZ + 0.0555 * L]),
  );
  addMast(body, [0, bridgeY + 0.011 * L, towerZ - 0.01 * L], 0.07 * L);
  for (const side of [-1, 1])
    addDish(body, [side * 0.024 * L, tierTop + 0.07 * L, towerZ - 0.04 * L], 0.016 * L, side);

  // Triple turrets along the spine, superfiring pairs fore and aft; two under the keel.
  for (const [z, yaw] of [
    [0.15, 0],
    [0.06, 0],
    [-0.28, Math.PI],
    [-0.36, Math.PI],
  ] as const) {
    addTurret(body, { at: [0, tierTop, z * L], size: 0.05 * L, barrels: 3, yaw });
  }
  // Sponsons down both flanks, below the running lights.
  for (const side of [-1, 1]) {
    for (const z of [0.22, 0.02, -0.18, -0.38]) {
      addSponson(body, hull, side, z * L, -0.016 * L, 0.03 * L);
    }
  }
  for (const z of [0.1, -0.3]) {
    addTurret(body, {
      at: [0, keelY - 0.02 * L, z * L],
      size: 0.04 * L,
      barrels: 2,
      roll: Math.PI,
      yaw: z > 0 ? 0 : Math.PI,
    });
  }

  // The main gun: a heavy barrel on an armoured mount at the bow, capacitor bands glowing.
  const mountZ = 0.3 * L;
  const mountY = deck + 0.018 * L;
  bow.add("metal", wedge(0.06 * L, 0.036 * L, 0.11 * L, 0.75, 0.8), place([0, mountY, mountZ]));
  const gunY = mountY + 0.004 * L;
  const muzzleZ = mountZ + 0.28 * L;
  bow.add("gun", rod(0.014 * L, muzzleZ - mountZ, 10), place([0, gunY, (mountZ + muzzleZ) / 2]));
  for (const z of [0.4, 0.46])
    bow.add("beam", rod(0.0165 * L, 0.025 * L, 10), place([0, gunY, z * L]));
  bow.add("gun", rod(0.02 * L, 0.035 * L, 10), place([0, gunY, muzzleZ]));

  // The engine block: a housing standing proud of the stern, six bells.
  const blockZ = hull.from - 0.03 * L;
  aft.add("plated", box(0.16 * L, 0.085 * L, 0.07 * L), place([0, 0, blockZ]));
  for (const x of [-0.05, 0, 0.05]) {
    for (const y of [-0.021, 0.021]) {
      addEngine(aft, engines, {
        at: [x * L, y * L, blockZ - 0.035 * L],
        r: 0.019 * L,
        hot: "drive",
        glow: kit.glow.drive,
        glowScale: 5,
      });
    }
  }

  // Running lights along both flanks, so the side facing the camera shows them.
  for (let i = 0; i < RUNNING_LIGHTS; i++) {
    const row = new Group();
    row.name = `running-light-${String(i)}`;
    const z = L * (0.33 - (0.76 * i) / (RUNNING_LIGHTS - 1));
    for (const flank of [-1, 1]) {
      const light = glowSprite(kit.glow.red, L * 0.04);
      light.position.set(flank * (halfWidth(hull, z) + 0.004 * L), 0.02 * L, 0);
      row.add(light);
    }
    row.position.z = z;
    model.add(row);
  }
  return finish(model);
}

/** Hornet drone: fuselage, swept wings with fins, a red sensor eye, twin guns, one thruster. */
function hornet(kit: ModelKit): Group {
  const model = new Group();
  const { body, bow, aft, finish, engines } = shipParts(kit, 10);
  body.add("metal", new CylinderGeometry(1.3, 1.5, 7, 8).rotateX(Math.PI / 2), place([0, 0, -0.5]));
  bow.add("metal", new ConeGeometry(1.3, 2.4, 8).rotateX(Math.PI / 2), place([0, 0, 4.2]));
  bow.add("lamp", new SphereGeometry(0.7, 10, 6), place([0, 0.55, 3.7]));
  const eye = glowSprite(kit.glow.red, 3.5);
  eye.position.set(0, 0.55, 3.9);
  model.add(eye);
  for (const side of [-1, 1]) {
    body.add(
      "armour",
      wedge(5.6, 0.35, 3.4, 0.45),
      place([side * 3.9, 0, -1.4], [0, side * 0.35, 0]),
    );
    body.add("metal", wedge(0.3, 2.6, 2.6, 1, 0.4), place([side * 6.6, 0, -2.3]));
    body.add("metal", rod(0.32, 4.6, 6), place([side * 2.3, 0.1, 2.1]));
    body.add("gun", rod(0.46, 0.7, 6), place([side * 2.3, 0.1, 4.3]));
  }
  body.add("armour", wedge(0.3, 2, 2.6, 1, 0.4), place([0, 1.9, -2.8]));
  addEngine(aft, engines, {
    at: [0, 0, -4],
    r: 1.05,
    hot: "drive",
    glow: kit.glow.drive,
    glowScale: 4.5,
  });
  return finish(model);
}

/** Missile: body, nose, two rings of fins, a nozzle, the exhaust plume. */
function missile(kit: ModelKit): Group {
  const model = new Group();
  const { body, bow, aft, finish, engines } = shipParts(kit, 4);
  body.add("metal", rod(0.36, 4.2, 10), place([0, 0, -0.3]));
  bow.add("metal", new ConeGeometry(0.36, 1.3, 10).rotateX(Math.PI / 2), place([0, 0, 2.45]));
  body.add("lamp", rod(0.38, 0.14, 10), place([0, 0, 1.65]));
  for (let k = 0; k < 4; k++) {
    const roll = place(NONE, [0, 0, Math.PI / 4 + (k * Math.PI) / 2]);
    body.add("gun", wedge(0.06, 0.9, 1.0, 1, 0.4), place([0, 0.75, -1.95], NONE, ONE, roll));
    body.add("gun", wedge(0.05, 0.45, 0.6, 1, 0.4), place([0, 0.55, 0.7], NONE, ONE, roll));
  }
  addEngine(aft, engines, {
    at: [0, 0, -2.4],
    r: 0.3,
    hot: "exhaust",
    glow: kit.glow.engine,
    glowScale: 50,
  });
  const plume = new Mesh(
    new ConeGeometry(0.6, 5, 8),
    new MeshBasicMaterial({ color: 0xffb070, transparent: true, opacity: 0.9 }),
  );
  plume.rotation.x = -Math.PI / 2;
  plume.position.z = -5.25;
  engines.add(plume);
  return finish(model);
}

const BUILDERS: Partial<Record<string, (kit: ModelKit) => Group>> = {
  missile,
  // No models of their own yet: a torpedo is a (larger) missile, a destroyer a frigate, a
  // fighter a drone and a carrier a battleship.
  torpedo: missile,
  hornet,
  frigate,
  destroyer: frigate,
  cruiser,
  battleship,
  fighter: hornet,
  carrier: battleship,
};

/** A procedural model for an enemy kind, bow along +z. Unknown kinds get a frigate. */
export function buildEnemy(kind: string, kit: ModelKit): Group {
  return (BUILDERS[kind] ?? frigate)(kit);
}

/**
 * Our battleship's dorsal armour: a long slab below the gameplay plane (bow along -z), with
 * hatches, vents, an antenna and PD turrets. `muzzle` marks the first turret's barrel tips,
 * where the intercept shot's tracers start.
 */
export function buildOwnHull(kit: ModelKit): { hull: Group; muzzle: Object3D } {
  const hull = new Group();
  const p = parts(kit, 120);
  const deck = -30;
  p.add("plated", new BoxGeometry(260, 60, 1_400, 6, 1, 24), place([0, -60, 0]));

  // Hatches and vent banks scattered over the deck, the same every time.
  const rng = seeded(23);
  for (let i = 0; i < 14; i++) {
    const w = 10 + rng() * 18;
    const d = 10 + rng() * 26;
    p.add(
      "armour",
      box(w, 1.2, d),
      place([(rng() - 0.5) * 220, deck + 0.6, (rng() - 0.5) * 1_300]),
    );
  }
  for (let i = 0; i < 8; i++) {
    const x = (rng() - 0.5) * 200;
    const z = (rng() - 0.5) * 1_250;
    for (let k = 0; k < 5; k++)
      p.add("metal", box(14, 1.6, 1.2), place([x, deck + 0.8, z + k * 2.6]));
  }
  addMast(p, [-60, deck, 120], 34);
  addDish(p, [-75, deck, 150], 9, -1);

  const muzzle = new Group();
  muzzle.position.copy(addTurret(p, { at: [40, deck, 30], size: 16, barrels: 2, pitch: 0.36 }));
  for (const [x, z, yaw] of [
    [-80, -300, 2.4],
    [70, -520, -0.6],
    [-50, 450, 0.9],
    [90, 280, -2.2],
  ] as const) {
    addTurret(p, { at: [x, deck, z], size: 16, barrels: 2, pitch: 0.36, yaw });
  }
  p.into(hull);
  hull.add(muzzle);

  // Running lights along the spine.
  const lights = parts(kit, 120);
  for (let z = -650; z <= 650; z += 130)
    lights.add("lamp", box(2, 1, 2), place([-120, deck + 1, z]));
  lights.into(hull);
  return { hull, muzzle };
}
