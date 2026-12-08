import type { DomainEvent, PlayerCommand, Scenario, Snapshot } from "../engine/index.ts";
import type { Comms } from "../game/comms.ts";
import type { ContactSelection } from "./selection.ts";

/** Where a panel sits in the control-room grid (see docs/mockups/control-room.png). */
export type PanelArea = "alert" | "left" | "centre" | "right" | "bottom" | "feed";

export interface PanelContext {
  readonly scenario: Scenario;
  /** Send a player command to the engine. */
  submit(command: PlayerCommand): void;
  /** Officers' voice lines: transcript and who is speaking. */
  readonly comms: Comms;
  /** The contact selected on the tactical plot (weapon assignment). */
  readonly selection: ContactSelection;
}

/** A mounted panel. Renders snapshots; turns input into commands via the context. */
export interface Panel {
  readonly element: HTMLElement;
  /** Called every frame with the latest snapshot and the events since the last frame. */
  update(snapshot: Snapshot, events: readonly DomainEvent[]): void;
}

export interface PanelDefinition {
  readonly id: string;
  readonly area: PanelArea;
  create(ctx: PanelContext): Panel;
}
