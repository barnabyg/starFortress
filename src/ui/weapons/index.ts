import type { WeaponCardDefinition } from "./card.ts";
import { lanceCard } from "./lanceCard.ts";
import { pdCard } from "./pdCard.ts";
import { railCard } from "./railCard.ts";

/**
 * Weapon cards, top to bottom, as in the mock-up (lance, rail, missiles, PD...). Add one line
 * per weapon ticket.
 */
export const weaponCards: readonly WeaponCardDefinition[] = [
  lanceCard,
  railCard("railFore"),
  railCard("railAft"),
  pdCard,
];
