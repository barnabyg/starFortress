import type { PanelDefinition } from "../panel.ts";
import { alertBar } from "./alertBar.ts";
import { damageControlPanel } from "./damageControl.ts";
import { heatPanel } from "./heat.ts";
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
  heatPanel,
  tacticalPlot,
  weaponsPanel,
  placeholderPanel("shields", "right", "Shield arcs"),
  damageControlPanel,
  placeholderPanel("camera-feed", "feed", "Camera feed"),
];
