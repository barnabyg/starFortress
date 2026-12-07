import type { PanelDefinition } from "../panel.ts";
import { alertBar } from "./alertBar.ts";
import { placeholderPanel } from "./placeholder.ts";
import { tacticalPlot } from "./tacticalPlot.ts";

/**
 * Control-room panels. Each is stacked into its grid area in list order. Add one line per
 * panel; replace a placeholder when its system's ticket lands.
 */
export const panels: readonly PanelDefinition[] = [
  alertBar,
  placeholderPanel("power", "left", "Reactor & power"),
  tacticalPlot,
  placeholderPanel("weapons", "right", "Weapons"),
  placeholderPanel("shields", "right", "Shield arcs"),
  placeholderPanel("damage-control", "bottom", "Damage control"),
  placeholderPanel("camera-feed", "feed", "Camera feed"),
];
