/** Compartments, fire, crew, DC teams and life support tuning. Starting values; expect to tune. */
export const damageControlTuning = {
  // --- hits ---
  /** Compartment damage (0 to 1) per point of hull damage a hit does. Missile 4 -> 0.12. */
  damagePerHit: 0.03,
  /** Crew killed per point of hull damage a hit does (rounded down, at least 0). */
  crewKilledPerDamage: 0.5,
  /** Fire-start chance per point of hull damage a hit does, before the heat multiplier. */
  fireChancePerDamage: 0.04,

  // --- heat ---
  /** Heat sink fraction above which heat raises fire risk. */
  heatFireThreshold: 0.6,
  /** Fire chance from hits is multiplied by 1 + this × how far the sink is above the threshold (0 to 1). */
  heatFireMultiplier: 2,
  /** Per-second chance of a spontaneous fire somewhere aboard with a full heat sink. */
  heatFireRate: 0.02,

  // --- evacuation ---
  /** Seconds to walk a compartment's full complement out (or back in). */
  evacuationTime: 10,

  // --- fire ---
  /** Intensity a new fire starts at (0 to 1). */
  fireStartIntensity: 0.15,
  /** In the repair window after a victory, the ship jumps out once a cook-off has this many seconds left. */
  repairWindowCookOffMargin: 1,
  /** Intensity gained per second while burning. Full fire in ~85 s if left alone. */
  fireGrowth: 0.01,
  /** Fires at or above this intensity can spread. */
  fireSpreadThreshold: 0.4,
  /** Per-second chance, at full intensity, that a fire spreads to one neighbour. */
  fireSpreadRate: 0.03,
  /** Compartment damage per second at full intensity. */
  fireDamageRate: 0.004,
  /** Crew killed per second at full intensity (fractions accumulate). */
  fireCrewKillRate: 0.4,
  /** Fire casualties are reported in batches at most this often, seconds. */
  casualtyReportInterval: 5,

  // --- magazine ---
  /**
   * Seconds a fire in the magazine may burn before the missiles cook off and the ship is lost.
   * Putting the fire out stops the countdown; a new fire starts it afresh.
   */
  cookOffSeconds: 40,
  /** Seconds left at which Damage Control calls the countdown, highest first. */
  cookOffCallouts: [10, 5],
  /** Share of the stored missiles flooding or venting the magazine destroys (rounded up). */
  magazineSpoilage: 0.5,

  // --- boarders ---
  /** Crew a boarder kills per second (fractions accumulate). */
  boarderKillRate: 0.15,
  /** Boarders a crew member (unarmed, but many) kills per second. 100 crew: 0.4 a second. */
  crewRepelRate: 0.004,
  /** Boarders a full team at full DC power kills per second. One team clears eight in ~50 s. */
  teamRepelRate: 0.16,
  /** Per-second chance, per boarder present, that a team fighting them loses a member. */
  teamBoarderCasualtyRate: 0.004,
  /**
   * Per-second chance that half of a compartment's boarders (two or more) push on into a
   * neighbour through an open door.
   */
  boarderSpreadRate: 0.02,
  /**
   * Per-second chance, per boarder, of starting a fire in the missile magazine (and so a
   * cook-off). Eight boarders: about one fire in 25 seconds.
   */
  boarderMagazineFireRate: 0.005,
  /** Compartment damage per boarder per second: eight wreck a compartment in ~2.5 minutes. */
  boarderDamageRate: 0.0008,

  // --- DC teams ---
  teamSize: 4,
  /** Seconds to get going, plus seconds per compartment walked through. */
  travelBase: 3,
  travelPerHop: 3,
  /** Fire intensity a full team at full DC power removes per second. Beats growth. */
  extinguishRate: 0.05,
  /** Compartment damage a full team at full DC power repairs per second. */
  repairRate: 0.012,
  /** Per-second chance, at full intensity, that a firefighting team loses a member. */
  teamCasualtyRate: 0.025,
  /** DC bus power that gives full team speed, PU (the default allocation). */
  dcFullPower: 5,
  /** Team work rate with the DC bus unpowered, as a fraction of full. */
  dcUnpoweredRate: 0.4,

  // --- crew and life support ---
  /** Life-support bus power that keeps the air fully breathable, PU (the default allocation). */
  lifeSupportFullPower: 8,
  /** Atmosphere (0 to 1) drift per second towards what life support sustains: minutes, not seconds. */
  atmosphereDecay: 0.004,
  atmosphereRecovery: 0.01,
  /** A compartment with no crew still runs its systems at this fraction (automation). */
  unmannedPerformance: 0.3,
  /** With no breathable air at all, crews still work systems at this fraction (masks, suits). */
  airlessPerformance: 0.4,
} as const;
