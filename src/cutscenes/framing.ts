import type { EnemyTypeId, Snapshot, Vec2 } from "../engine/index.ts";
import type { PresentationPlan } from "./plan.ts";

/** A point in shot space: gameplay-plane metres plus a cosmetic altitude `z`. */
export interface Vec3 extends Vec2 {
  z: number;
}

export interface FramedSubject {
  id: string;
  kind: EnemyTypeId;
  /** Current snapshot position while alive; where it died once it has gone. */
  position: Vec2;
  alive: boolean;
}

/** Where every entity is and where the camera looks, for one frame of a shot. */
export interface Framing {
  subjects: FramedSubject[];
  /** Our ship (at the origin of the gameplay plane), bow along `heading`. */
  ship: { position: Vec2; heading: number };
  camera: Vec3;
  target: Vec3;
}

/** Rough size of a hull for camera distance, metres. Unknown kinds count as a frigate. */
const SUBJECT_SIZE: Partial<Record<string, number>> = {
  missile: 6,
  torpedo: 9,
  hornet: 12,
  frigate: 120,
  destroyer: 140,
  cruiser: 300,
  jammer: 150,
  battleship: 600,
  fighter: 12,
  carrier: 560,
};

/** Rough length of an enemy kind's hull, metres (unknown kinds count as a frigate). */
export const subjectSize = (kind: string): number => SUBJECT_SIZE[kind] ?? 120;

const unit = (v: Vec2): Vec2 => {
  const length = Math.hypot(v.x, v.y);
  return length > 0 ? { x: v.x / length, y: v.y / length } : { x: 0, y: 1 };
};

/**
 * Frame a shot at progress `t` (0 start, 1 end) against the latest snapshot. Pure, so the
 * renderer stays a thin Three.js adapter and the camera rules are testable without WebGL.
 */
export function frameShot(plan: PresentationPlan, snapshot: Snapshot, t: number): Framing {
  const subjects = plan.entityIds.map((id): FramedSubject => {
    const contact = snapshot.contacts.find((c) => c.id === id);
    if (contact) {
      // An unidentified contact (kind null) is still the plan's subject kind.
      const kind = contact.kind ?? plan.subjectKind;
      return { id, kind, position: { ...contact.position }, alive: true };
    }
    // Gone from the snapshot (it is the thing that died): hold it where the event left it.
    return { id, kind: plan.subjectKind, position: { ...plan.focus }, alive: false };
  });
  const subject = subjects[0]?.position ?? plan.focus;
  const ship = { position: { ...snapshot.ship.position }, heading: snapshot.ship.heading };
  const target: Vec3 = { x: subject.x, y: subject.y, z: 0 };
  const progress = Math.min(1, Math.max(0, t));

  // Unit vector from our ship out towards the subject, and its right-hand perpendicular.
  const out = unit({ x: subject.x - ship.position.x, y: subject.y - ship.position.y });
  const side = { x: out.y, y: -out.x };
  const size = subjectSize(plan.subjectKind);

  if (plan.shot === "pdIntercept") {
    // Low over our hull, looking out at the kill, easing in slowly: "relief".
    const distance = Math.hypot(subject.x - ship.position.x, subject.y - ship.position.y);
    const back = Math.min(Math.max(distance * 0.9, 60), 400) * (1 - 0.15 * progress);
    return {
      subjects,
      ship,
      target,
      camera: {
        x: subject.x - out.x * back + side.x * back * 0.45,
        y: subject.y - out.y * back + side.y * back * 0.45,
        z: back * 0.25,
      },
    };
  }

  if (plan.shot === "capitalArrival") {
    // Low off her bow quarter, close enough that the hull fills the frame, pushing in slowly:
    // "dread". The renderer turns her broadside-on to us, so `side` runs along her length.
    const back = size * (1.7 - 0.6 * progress);
    const across = size * (0.9 - 0.25 * progress);
    return {
      subjects,
      ship,
      target,
      camera: {
        x: subject.x - out.x * back + side.x * across,
        y: subject.y - out.y * back + side.y * across,
        z: -size * 0.15,
      },
    };
  }

  // Orbit cam around the dying ship, close enough to watch her break up: "triumph".
  const radius = Math.max(size * 1.9, 60);
  const angle = (-35 + 70 * progress) * (Math.PI / 180);
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  return {
    subjects,
    ship,
    target,
    camera: {
      x: subject.x - (out.x * cos - side.x * sin) * radius,
      y: subject.y - (out.y * cos - side.y * sin) * radius,
      z: radius * 0.3,
    },
  };
}
