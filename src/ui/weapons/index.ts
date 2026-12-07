import type { WeaponCardDefinition } from "./card.ts";
import { pdCard } from "./pdCard.ts";

/**
 * Weapon cards, top to bottom, as in the mock-up (lance, rail, missiles, PD...). Add one line
 * per weapon ticket.
 */
export const weaponCards: readonly WeaponCardDefinition[] = [pdCard];
