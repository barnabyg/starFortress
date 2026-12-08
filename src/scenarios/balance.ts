/**
 * Headless balance runs: play an engagement with a scripted player and a fixed seed, no UI.
 * Used by the balance tests and handy for tuning (`runScripted(campaign[2].scenario, 1, ...)`).
 */
import {
  bearing,
  createEngagement,
  dcTeamIds,
  enemyTypes,
  range,
  type ContactView,
  type PlayerCommand,
  type Scenario,
  type Snapshot,
} from "../engine/index.ts";

/** Looks at the battle once per decision interval and returns the commands to give. */
export type ScriptedPlayer = (snapshot: Snapshot) => PlayerCommand[];

export interface ScriptedResult {
  outcome: Snapshot["outcome"];
  /** The final snapshot (the frozen end state when the engagement finished). */
  snapshot: Snapshot;
}

/** Run `scenario` for up to `maxSeconds` of simulated time, asking `player` every `interval` s. */
export function runScripted(
  scenario: Scenario,
  seed: number,
  player: ScriptedPlayer,
  maxSeconds: number,
  interval = 1,
): ScriptedResult {
  const engagement = createEngagement(scenario, seed);
  for (let t = 0; t < maxSeconds; t += interval) {
    for (const command of player(engagement.snapshot())) engagement.submit(command);
    engagement.advance(interval);
    engagement.drainEvents();
    if (engagement.snapshot().outcome) break;
  }
  const snapshot = engagement.snapshot();
  return { outcome: snapshot.outcome, snapshot };
}

/** Does nothing at all: default power, default PD rule, no targets, no helm. */
export const passivePlayer: ScriptedPlayer = () => [];

const threatRank = (contact: ContactView): number => {
  switch (contact.kind) {
    case "battleship":
      return 0;
    case "cruiser":
      return 1;
    case "frigate":
      return 2;
    default:
      return 3;
  }
};

/**
 * A competent but simple captain: PD and sensors powered up, radiators out, rail batteries and
 * the lance on the biggest craft (nearest first among equals), bow turned onto the lance
 * target, and DC teams sent to fires.
 */
export function referencePlayer(): ScriptedPlayer {
  let setUp = false;
  return (snapshot) => {
    const commands: PlayerCommand[] = [];
    if (!setUp) {
      setUp = true;
      commands.push(
        { type: "setBusAllocation", system: "pd", power: 22 },
        { type: "setBusAllocation", system: "rail", power: 8 },
        { type: "setBusAllocation", system: "lance", power: 15 },
        { type: "setLanceChargeRate", rate: 15 },
        { type: "boostShieldArc", arc: "bow" },
        { type: "setRadiators", extended: true },
      );
    }
    const ship = snapshot.ship.position;
    const craft = snapshot.contacts
      .filter((c) => c.detected && c.kind !== null && enemyTypes[c.kind].category === "craft")
      .sort(
        (a, b) =>
          threatRank(a) - threatRank(b) || range(ship, a.position) - range(ship, b.position),
      );
    const target = craft[0];
    if (target) {
      commands.push(
        { type: "assignWeapon", weapon: "railFore", targetId: target.id },
        { type: "assignWeapon", weapon: "railAft", targetId: target.id },
      );
      if (threatRank(target) < 3) {
        commands.push(
          { type: "assignWeapon", weapon: "lance", targetId: target.id },
          { type: "setHeading", heading: Math.round(bearing(ship, target.position)) },
        );
      }
    }
    const fires = Object.values(snapshot.damageControl.compartments).filter((c) => c.fire > 0);
    fires.forEach((fire, i) => {
      const teamId = dcTeamIds[i];
      const team = snapshot.damageControl.teams.find((t) => t.id === teamId);
      if (teamId && team?.status === "idle" && team.location !== fire.id) {
        commands.push({ type: "moveDcTeam", team: teamId, compartment: fire.id });
      }
    });
    return commands;
  };
}
