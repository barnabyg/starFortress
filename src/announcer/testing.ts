/** Builders for announcer tests: snapshots and events without running a full engagement. */
import {
  createEngagement,
  polar,
  type DomainEvent,
  type EnemyTypeId,
  type SizeClass,
  type Snapshot,
} from "../engine/index.ts";

/**
 * An enemy kind by name. Lets tests use first-playable kinds (cruiser, frigate, battleship)
 * before their engine tickets add them to `enemyTypes`; the announcer only uses the name.
 */
export const kind = (name: string): EnemyTypeId => name as EnemyTypeId;

type ContactView = Snapshot["contacts"][number];

const SIZES: Readonly<Record<string, SizeClass>> = {
  hornet: "small",
  missile: "small",
  frigate: "medium",
  cruiser: "large",
  battleship: "capital",
};

const base = createEngagement({ id: "announcer-test", name: "Test", waves: [] }, 1).snapshot();

export function snapshot(
  overrides: { time?: number; heading?: number; contacts?: ContactView[]; hull?: number } = {},
): Snapshot {
  return {
    ...base,
    time: overrides.time ?? 10,
    ship: { position: { x: 0, y: 0 }, heading: overrides.heading ?? 0 },
    contacts: overrides.contacts ?? [],
    hull: { integrity: overrides.hull ?? base.hull.max, max: base.hull.max },
  };
}

/** An identified contact at a compass bearing and range from the ship (at the origin). */
export function contact(
  id: string,
  kindName: string,
  bearing: number,
  range = 20_000,
): ContactView {
  return {
    id,
    kind: kind(kindName),
    identified: true,
    sizeClass: SIZES[kindName] ?? "medium",
    waveId: "w1",
    position: polar({ x: 0, y: 0 }, bearing, range),
    velocity: { x: 0, y: 0 },
    detected: true,
    hull: 10,
  };
}

/** Sensors pick the contact up: size only, no type. */
export function detected(c: ContactView, time = 10): DomainEvent {
  return {
    type: "contactDetected",
    time,
    contactId: c.id,
    sizeClass: c.sizeClass,
    bearing: 0,
    range: 0,
    position: { ...c.position },
  };
}

/** Sensors resolve what the contact is. */
export function identified(c: ContactView, time = 10): DomainEvent {
  return {
    type: "contactIdentified",
    time,
    contactId: c.id,
    kind: c.kind ?? kind("unknown"),
    bearing: 0,
    range: 0,
    position: { ...c.position },
  };
}
