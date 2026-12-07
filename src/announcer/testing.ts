/** Builders for announcer tests: snapshots and events without running a full engagement. */
import {
  createEngagement,
  polar,
  type Contact,
  type DomainEvent,
  type EnemyTypeId,
  type Snapshot,
} from "../engine/index.ts";

/**
 * An enemy kind by name. Lets tests use first-playable kinds (cruiser, frigate, battleship)
 * before their engine tickets add them to `enemyTypes`; the announcer only uses the name.
 */
export const kind = (name: string): EnemyTypeId => name as EnemyTypeId;

const base = createEngagement({ id: "announcer-test", name: "Test", waves: [] }, 1).snapshot();

export function snapshot(
  overrides: { time?: number; heading?: number; contacts?: Contact[]; hull?: number } = {},
): Snapshot {
  return {
    ...base,
    time: overrides.time ?? 10,
    ship: { position: { x: 0, y: 0 }, heading: overrides.heading ?? 0 },
    contacts: overrides.contacts ?? [],
    hull: { integrity: overrides.hull ?? base.hull.max, max: base.hull.max },
  };
}

/** A contact at a compass bearing and range from the ship (at the origin). */
export function contact(id: string, kindName: string, bearing: number, range = 20_000): Contact {
  return {
    id,
    kind: kind(kindName),
    waveId: "w1",
    position: polar({ x: 0, y: 0 }, bearing, range),
    velocity: { x: 0, y: 0 },
    detected: true,
    hull: 10,
  };
}

export function detected(c: Contact, time = 10): DomainEvent {
  return {
    type: "contactDetected",
    time,
    contactId: c.id,
    kind: c.kind,
    bearing: 0,
    range: 0,
    position: { ...c.position },
  };
}
