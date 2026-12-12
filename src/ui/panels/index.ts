import type { PanelDefinition } from "../panel.ts";
import { alertBar } from "./alertBar.ts";
import { cinematicsPanel } from "./cinematics.ts";
import { damageControlPanel } from "./damageControl.ts";
import { heatPanel } from "./heat.ts";
import { helmPanel } from "./helm.ts";
import { powerPanel } from "./power.ts";
import { repairWindowBanner } from "./repairWindow.ts";
import { shieldsPanel } from "./shields.ts";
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
  repairWindowBanner,
  weaponsPanel,
  shieldsPanel,
  damageControlPanel,
  helmPanel,
  cinematicsPanel,
];
