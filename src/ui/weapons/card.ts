import type { DomainEvent, Snapshot } from "../../engine/index.ts";
import type { PanelContext } from "../panel.ts";

/**
 * A mounted weapon group: its summary row in the weapons panel and the controls shown when
 * that row is selected.
 */
export interface WeaponGroup {
  /**
   * Summary row (`.wrow`): name and status on the first line, target and ammunition on the
   * second. Phrasing content only, as it sits inside the row's tab button. Its `.nm` span names
   * the group.
   */
  readonly summary: HTMLElement;
  /** The group's controls (`.rules`), shown in the detail area while the group is selected. */
  readonly controls: HTMLElement;
  /** Called every frame, selected or not. */
  update(snapshot: Snapshot, events: readonly DomainEvent[]): void;
}

/**
 * One weapon group in the weapons panel: the spinal lance, one rail battery, the missile
 * launchers, or the PD.
 */
export interface WeaponGroupDefinition {
  readonly id: string;
  create(ctx: PanelContext): WeaponGroup;
}
