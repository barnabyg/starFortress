import type { PanelDefinition } from "../panel.ts";
import { alertBar } from "./alertBar.ts";
import { cameraFeedPanel } from "./cameraFeed.ts";
import { placeholderPanel } from "./placeholder.ts";
import { powerPanel } from "./power.ts";
import { tacticalPlot } from "./tacticalPlot.ts";
import { weaponsPanel } from "./weapons.ts";

/**
 * Control-room panels. Each is stacked into its grid area in list order. Add one line per
 * panel; replace a placeholder when its system's ticket lands.
 */
export const panels: readonly PanelDefinition[] = [
  alertBar,
  powerPanel,
  tacticalPlot,
  weaponsPanel,
  placeholderPanel("shields", "right", "Shield arcs"),
  placeholderPanel("damage-control", "bottom", "Damage control"),
  cameraFeedPanel,
];
