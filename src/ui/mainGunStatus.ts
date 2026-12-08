import {
  arcOf,
  relativeBearing,
  type Arc,
  type DeepReadonly,
  type Snapshot,
  type Vec2,
} from "../engine/index.ts";

export interface MainGunWarning {
  contactId: string;
  position: DeepReadonly<Vec2>;
  /** The arc the shot would strike if it fired now. */
  arc: Arc;
  /** Charge progress, 0 just started to 1 firing. */
  progress: number;
  /** Plot text, e.g. "MAIN GUN → STBD · 8 s". */
  label: string;
}

const ARC_LABEL: Readonly<Record<Arc, string>> = {
  bow: "BOW",
  starboard: "STBD",
  stern: "STERN",
  port: "PORT",
};

/** Every visible main gun mid-charge, with a countdown and the arc it is laid on. */
export function mainGunWarnings(snapshot: Snapshot): MainGunWarning[] {
  return snapshot.contacts.flatMap((contact) => {
    const charge = contact.mainGun;
    if (!contact.detected || !charge) return [];
    const total = charge.firesAt - charge.chargeStartedAt;
    const left = Math.max(0, charge.firesAt - snapshot.time);
    const arc = arcOf(
      relativeBearing(snapshot.ship.position, snapshot.ship.heading, contact.position),
    );
    return [
      {
        contactId: contact.id,
        position: contact.position,
        arc,
        progress: total > 0 ? Math.min(1, 1 - left / total) : 1,
        label: `MAIN GUN → ${ARC_LABEL[arc]} · ${String(Math.ceil(left))} s`,
      },
    ];
  });
}
