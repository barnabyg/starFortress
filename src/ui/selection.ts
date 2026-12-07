/**
 * The contact the player has selected on the tactical plot, shared by panels (the plot sets
 * it; weapon cards assign their weapon to it). UI state only; the engine never sees it.
 */
export interface ContactSelection {
  readonly current: () => string | null;
  /** Select a contact, or pass null to clear the selection. */
  readonly select: (contactId: string | null) => void;
}

export function createContactSelection(): ContactSelection {
  let selected: string | null = null;
  return {
    current: () => selected,
    select: (contactId) => {
      selected = contactId;
    },
  };
}
