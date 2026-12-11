import type { WeaponGroupDefinition } from "./card.ts";
import { lanceGroup } from "./lanceCard.ts";
import { launcherGroup } from "./launcherCard.ts";
import { pdGroup } from "./pdCard.ts";
import { railGroup } from "./railCard.ts";

/**
 * Weapon groups, top to bottom, as in the mock-up (lance, rail, missiles, PD...). Add one line
 * per weapon ticket.
 */
export const weaponGroups: readonly WeaponGroupDefinition[] = [
  lanceGroup,
  railGroup("railFore"),
  railGroup("railAft"),
  launcherGroup,
  pdGroup,
];
