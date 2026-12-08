import type { Panel, PanelContext } from "../panel.ts";

/**
 * One weapon's card in the weapons panel (`.wcard`: name and status on the first row, detail
 * and counter on the second, controls below). Same shape as a panel, minus the grid area.
 */
export interface WeaponCardDefinition {
  readonly id: string;
  create(ctx: PanelContext): Panel;
}
