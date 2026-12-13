import { Box3, Mesh, type Object3D, Sprite, Texture, Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { subjectSize } from "./framing.ts";
import {
  buildEnemy,
  buildOwnHull,
  type ModelKit,
  RUNNING_LIGHTS,
  triangleCount,
} from "./models.ts";

// Plain textures: building geometry needs no canvas or WebGL.
const kit: ModelKit = {
  plating: { map: new Texture(), emissive: new Texture() },
  glow: { engine: new Texture(), red: new Texture(), drive: new Texture() },
};

/** Triangle budgets per model, so a full-screen shot stays cheap on integrated graphics. */
const BUDGET = {
  missile: 400,
  hornet: 600,
  frigate: 1_500,
  cruiser: 3_200,
  battleship: 4_800,
  // No models of their own yet: a fighter flies as a drone, a carrier as a battleship.
  fighter: 600,
  carrier: 4_800,
} as const;

/** Bounds of a model's meshes, in its own frame (sprites left out). */
function meshBounds(root: Object3D): Box3 {
  root.updateMatrixWorld(true);
  const bounds = new Box3();
  root.traverse((node) => {
    if (node instanceof Mesh) bounds.expandByObject(node, true);
  });
  return bounds;
}

const sprites = (root: Object3D): Sprite[] => {
  const found: Sprite[] = [];
  root.traverse((node) => {
    if (node instanceof Sprite) found.push(node as Sprite);
  });
  return found;
};

describe("enemy models", () => {
  for (const kind of Object.keys(BUDGET) as (keyof typeof BUDGET)[]) {
    describe(kind, () => {
      const model = buildEnemy(kind, kit);

      it(`stays within ${String(BUDGET[kind])} triangles`, () => {
        expect(triangleCount(model)).toBeLessThanOrEqual(BUDGET[kind]);
      });

      it("keeps its size, so the camera framing still fits", () => {
        const size = meshBounds(model).getSize(new Vector3());
        const length = subjectSize(kind);
        const longest = Math.max(size.x, size.z);
        expect(longest).toBeGreaterThan(length * 0.9);
        expect(longest).toBeLessThan(length * 1.9);
      });

      it("has glowing engines aft and a prow forward", () => {
        const engines = model.getObjectByName("engines");
        const prow = model.getObjectByName("prow");
        if (!engines || !prow) throw new Error("missing engines or prow");
        const glows = sprites(engines);
        expect(glows.length).toBeGreaterThan(0);
        for (const glow of glows) expect(glow.position.z).toBeLessThan(0);
        const bow = meshBounds(prow);
        const aft = meshBounds(engines);
        expect(bow.min.z).toBeGreaterThan(aft.max.z);
      });
    });
  }

  it("draws warships in a handful of meshes, not one per part", () => {
    for (const kind of ["frigate", "cruiser", "battleship"]) {
      let meshes = 0;
      buildEnemy(kind, kit).traverse((node) => {
        if (node instanceof Mesh) meshes++;
      });
      expect(meshes).toBeLessThanOrEqual(16);
    }
  });

  it("gives the battleship her running-light rows, one lamp per flank, bow to stern", () => {
    const model = buildEnemy("battleship", kit);
    const rows = Array.from({ length: RUNNING_LIGHTS }, (_, i) =>
      model.getObjectByName(`running-light-${String(i)}`),
    );
    for (const row of rows) expect(row && sprites(row)).toHaveLength(2);
    const z = rows.map((row) => row?.position.z ?? Number.NaN);
    for (let i = 1; i < z.length; i++) expect(z[i]).toBeLessThan(z[i - 1] ?? Number.NaN);
  });

  it("builds an unknown kind as a frigate", () => {
    expect(triangleCount(buildEnemy("mystery", kit))).toBe(
      triangleCount(buildEnemy("frigate", kit)),
    );
  });
});

describe("our hull", () => {
  it("puts the tracer muzzle at a turret's barrel tips, above the deck", () => {
    const { hull, muzzle } = buildOwnHull(kit);
    expect(muzzle.parent).toBe(hull);
    expect(muzzle.position.y).toBeGreaterThan(-30);
    expect(muzzle.position.distanceTo(new Vector3(40, -30, 30))).toBeLessThan(40);
  });

  it("stays within its triangle budget", () => {
    expect(triangleCount(buildOwnHull(kit).hull)).toBeLessThanOrEqual(3_000);
  });
});
