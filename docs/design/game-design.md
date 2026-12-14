# Star Fortress — Game Design Document

Status: draft 1 (2026-12-07). Mock-ups: [`docs/mockups/`](../mockups/README.md). Decisions: [`docs/adr/`](../adr/). Terms: [`GLOSSARY.md`](../../GLOSSARY.md).

## 1. Pitch

You command the battleship *Star Fortress* from her Combat Information Centre. You never fly the ship like a fighter: you run it, the way a captain does — through power buses, weapon assignments, shield arcs, damage-control teams and the voices of your officers. Every few minutes something comes out of the dark. Early on, the right answer is obvious. Later, three things are happening at once, the reactor is running hot, there is a fire next to the missile magazine, and the only way to save the ship is to give something up.

When something big happens — a capital ship arrives, a missile dies 40 metres from the hull, an enemy cruiser breaks in half — the game cuts to a short, real-time cinematic of *that exact event*, rendered from the live simulation.

## 2. Design pillars

1. **Every unit of power is a decision.** The reactor never makes enough for everything. Gameplay is choosing what to starve.
2. **Problems compound.** Damage, heat, fire and crew loss feed each other. A neglected small problem becomes a large one.
3. **Feel the ship.** Tactile controls, a bridge that hums louder as the reactor climbs, lights that dim when you overdraw the bus, officers who sound worried.
4. **Earned spectacle.** Cut-scenes show what the player's decisions caused. They are a reward and a warning, never filler, and they never steal control time.
5. **Readable under pressure.** At high intensity the player must still be able to tell, within a second, what is wrong and where.

## 3. Core loop

```
 Detect ──► Assess ──► Allocate ──► Act ──► Consequence ──► (cut-scene / announcement)
   ▲                                                              │
   └──────────────────────────────────────────────────────────────┘
```

- **Detect:** sensors produce *contacts*. Sensor power determines how early, and how accurately, threats are identified.
- **Assess:** the tactical plot and announcer tell you what it is, where (bearing / range) and how long you have.
- **Allocate:** route power, heat capacity, crew and ammunition.
- **Act:** assign weapons to targets, rotate the ship to present a shield arc or bring the spinal gun to bear, dispatch damage-control teams.
- **Consequence:** hits, kills, damage, fires — which create new problems to allocate against.

The game runs in real time. An optional **tactical pause** exists on the easiest difficulty only; higher difficulties use the cut-scene slow-motion (§8.3) as the only breathing room.

## 4. Structure

- **Engagement:** one battle, 3–12 minutes. Ends when all threats are destroyed or withdrawn, when the FTL drive finishes spooling and you jump out, or when the ship is lost.
- **Repair window:** destroying the last threat secures the area. The victory, its score and its time are locked in at that moment, and the ship has 45 s (`campaignTuning.repairWindow`) before it jumps out. Only power, heat, damage control and the alert keep running: DC teams fight fires and repair, which carries into the refit. A banner over the plot shows the time to the jump and an **End now** button; Damage Control calls it ("Area secure, we jump in forty-five seconds, Captain."). Nothing in the window can lose the engagement: a burning magazine about to cook off ends the window early instead of detonating. Scenarios run outside the campaign and skirmish (tests, balance runs) have no window unless they set `repairWindow`.
- **Campaign:** a sequence of engagements with escalating *threat budgets* (§7), eight so far (the campaign data, `src/scenarios/campaign.ts`, sets the count; a saved campaign carries on into engagements added later, and the final screen follows the last one). Between engagements: a short refit screen. A victory earns the difficulty's pool of **refit supplies** (Easy 120, Normal 100, Hard 90) and a withdrawal half of it; supplies left unspent carry over to the next refit, up to 50. Repairs and restocks cost supplies per unit: 1 per percent of maximum hull, 0.25 per percent of a compartment's damage, 0.5 per crew member, 0.01 per PD round, 0.1 per rail slug and 2 per missile. Concluding an engagement banks its score and leaves a **pending refit**: the ship as the engagement left it and the supplies to spend (earned plus carried). The refit screen is an allocation form, with one row per category (hull, PD rounds, each rail battery's slugs, missiles) and one per damaged or under-crewed compartment (its repair and its crew). Each row has a stepper (1 % hull, 4 % compartment damage, 1 crew member, 100 PD rounds, 10 slugs or 1 missile a press), the supplies it costs, and its effect before and after. The screen also shows the supplies left, a reset to the standard allocation, the readiness lines as the allocation leaves the ship, and a line naming the next engagement's known threats (its set pieces, roster and scripted waves). It opens on the **standard allocation**, so confirming at once accepts it in one press. That allocation makes good 80 % of what was lost in each category, in priority order — crew (manned systems first), PD rounds up to three quarters of the magazine (`pdFloor`), hull, compartments (reactor, magazine, then the rest), then the rest of the PD rounds, rail slugs and missiles in proportion to what was used — as far as the supplies go, so after a hard fight ammunition is what runs short, though never PD below the floor while supplies last. The PD floor keeps a captain who always accepts the standard allocation from reaching the finale with PD nearly dry, as the hull-first order alone would. A hand allocation for the coming fight can do better. The steppers refuse a step the supplies left can't pay for or one past full. Supplies show in tenths, rounded down, and a step the supplies left would pay for less than a tenth of is refused, so supplies shown as 0 buy nothing. Every control is a button, so the keyboard reaches them all; the confirm control has focus when the screen opens. DC teams always return to full strength free. Compartment damage the refit leaves below 5 % is cleared (`refitClearsDamageBelow`), so a room once hit can come back clean. The refit is applied only when the captain confirms. The pending refit is saved (campaign save version 3, with the carried supplies), so a reload at the refit comes back to it and no refit is lost or repeated. Version-1 and version-2 saves load ready for their next engagement with no supplies carried. All of it is tuning data (`campaignTuning.refitSupplies`). Meta-progression (ship upgrades) is out of scope for the first playable version.
- **Skirmish:** play beyond the campaign, offered on the title screen beside it with the same difficulty choice. A run is a string of rounds; each round is an engagement the threat director (§7) builds from every enemy type it knows (capital ships as set pieces once the budget can carry them), at a threat budget that rises every round, with more overlapping waves as it grows. Between rounds comes the campaign's refit screen, damage carried over; there the player confirms an allocation and goes on to the next round, or ends the run. A run waiting at its refit is saved apart from the campaign, so after a reload the title screen offers **Continue skirmish** back to that refit; once the next round starts the run is no longer saved, and a reload mid-round ends it. A loss, a withdrawal (an FTL jump banks the round's score but cannot carry the run on, so jumping out every round can't farm score), or ending at a refit, ends the run with its total score (the sum of its won and withdrawn rounds); abandoning a round from the in-game menu ends the run too. The end screen shows the run's seed, and the best run score per difficulty is kept locally, apart from campaign progress. Round tuning lives in `skirmishTuning`.
- **Score:** each engagement's end screen shows a score built from hull kept, the result, kills, missiles stopped, speed and ammunition used (a cost), multiplied by difficulty, with a bronze / silver / gold rating of the fight before the multiplier. The campaign keeps a running total of its won and withdrawn engagements and shows it on its final screen.
- **Loss conditions:** hull integrity reaches zero; reactor containment breach; magazine detonation (a magazine fire left burning until its cook-off countdown runs out); crew effectiveness falls to zero (life support failure). The end screen names the cause ("Missile magazine detonated"), and a detonation first plays the major-hit interior cut-scene, which the end screen waits for.
- **Difficulty** scales the enemy, never the rules: enemy count per wave (capital ships excepted), enemy hit chance and enemy damage, plus the refit supplies a victory earns. Easy also allows the tactical pause.
- **Balance bands are the tuning contract.** Three scripted players are run headlessly over every campaign engagement and difficulty, on a fixed set of seeds, both with a fresh ship and through the whole campaign in sequence, taking the standard allocation at each refit. A *passive* player (does nothing) loses engagements 2–7 and finishes engagement 1 below 70 % hull; a *careless* player (sets power once, never steers or sends DC teams) loses from engagement 3 on; a *competent* player wins everything on Easy above 60 % hull, wins everything on Normal at 30–80 % hull (and the whole campaign in sequence), and loses at least once on Hard (fresh, engagements 4–7 may beat it; if it wins them it ends below 50 % hull), though in sequence it gets past engagement 2 on at least one seed in five (checked over 20 seeds, since a share needs more runs than the fixed set). Retune through tuning data until the bands pass; change a band only on purpose. The exact bands live with the band tests (`src/scenarios/balanceBands.ts`).

## 5. Ship systems

All numbers are first-pass tuning values, expressed in abstract **power units (PU)** and **heat units (HU)**.

### 5.1 Reactor and power bus

| Setting | Output | Heat | Notes |
|---|---|---|---|
| Standby | 40 PU | low | Default between engagements. |
| Nominal | 100 PU | moderate | Safe indefinitely. |
| Overdrive | up to 130 PU | high, rising non-linearly | Raises *containment stress*. Above a threshold, random containment faults begin. |
| SCRAM | 0 PU | — | Emergency shutdown. Guarded switch. Restart takes 45 s. Battery bank only. |

- **Battery bank:** stores ~200 PU-seconds. Absorbs short spikes; drains when demand exceeds output.
- **Capacitors:** separate store for the spinal lance; charged from the bus at a chosen rate.
- **Brown-out:** if demand exceeds supply and the battery is empty, systems lose power in *priority order*, which the player sets (drag-to-reorder list). A bad priority order is a classic way to lose shields at the worst moment.
- **Bus damage:** each of two power trunks (port / starboard) can be cut by damage; systems on a cut trunk must be cross-connected manually (costs efficiency).

### 5.2 Heat

- Every PU consumed becomes heat. Weapons and overdrive generate extra.
- **Radiators** shed heat. Extended radiators shed 3× more but are fragile and visible (enemy targeting priority rises). Retracting them in combat is safe but heat accumulates.
- **Heat sink** buffer. When full: systems throttle, crew effectiveness falls in hot compartments, and fires become more likely.
- Venting the heat sink (dumping coolant) empties it instantly, once per engagement — a panic button.

### 5.3 Shields

- Four arcs: **bow, stern, port, starboard.** Each arc has its own generator and power allocation.
- Shields stop energy weapons and blunt missiles; kinetic rounds partially penetrate to **armour**, and torpedoes pierce them most of all.
- Re-balancing power between arcs is instant but generators *ramp* (2–4 s to reach strength), so the player must anticipate.
- Overloading an arc beyond its rating gives a short burst of extra strength and risks burning out the generator.

### 5.4 Weapons

| Weapon | Power | Ammo | Role | Constraint |
|---|---|---|---|---|
| **Spinal lance** | very high (via capacitors) | — | Kills capital ships | Fires along the bow only: the ship must be rotated onto target with the drive. 8 s charge. |
| **Rail batteries** (2 × fore, 2 × aft) | low | slugs | General anti-ship | Turret arcs; slow to traverse. |
| **Missile launchers** | low | missiles (finite) | Long-range anti-ship | Magazine is a fire/explosion risk when damaged. |
| **Point defence (PD) cannons** | medium | rounds | Kills missiles, drones, fighters | Four clusters, one per quadrant. Automatic within assigned priority. |
| **PD lasers** | high | — | Same as PD, no ammo | Draws heavily from the bus; ineffective when jammed. |
| **Decoys / ECM** | medium | decoys | Spoofs missile guidance | ECM emission makes you easier to locate. |

Weapons are assigned to contacts by the player; each weapon also has an **auto mode** with a configurable rule (nearest, most dangerous, protect arc). Automation is a tool, not a solution: auto PD will happily spend all its ammunition on drones while a torpedo gets through.

**The rails are the main anti-ship weapon.** They reach 35 km, as far as any warship can strike (a frigate salvo, 30 km; a battleship main gun, 28 km), and hit any warship at least half the time at the range it holds. Drones are point defence's job: rails can hit one up close, but rarely. The spinal lance kills a cruiser in one shot and a battleship in two. A balance retune must find difficulty elsewhere (enemy hull, wave sizes, difficulty factors) rather than weaken them; the rail tests check this role.

Rail batteries start each engagement on **manual**; switching a battery to **auto** spares the player assigning every target by hand, at a price: an auto battery firing at its own pick hits less often (×0.75) than one firing at a target the player assigned. Each battery can be switched between **manual** and **auto**; the rule (**nearest**, or **most dangerous**: highest threat tier as far as sensors have identified it, else by size class, then nearest) is shared. An auto battery picks a craft inside its arc and range when it has none or its own pick dies, leaves the arc or goes out of range, and prefers a target no other battery is on. Rails leave munitions to PD. A player's assignment overrides auto until that target is gone; **Assign all** points every battery that can bear, and the missile launchers if the contact is in their range, at the selected contact.

**Missile launchers** (two tubes, 45 km) are a bus consumer of their own (3 PU slider by default, housed in the forward battery) that draws power only while it has a target to engage. They are assigned by hand like a manual rail battery and have no auto mode. Each reload (15 s at full power) they launch one missile per tube at the target. Our missiles fly to it as plot contacts with their own glyph (a hollow cyan dart) and resolve on arrival: the target's own defences may shoot them down (30 % against cruisers and battleships), they may miss (small, agile targets such as drones are hard to hit), or they strike for 3 damage. A missile whose target dies first is lost. The magazine holds only 8 missiles, so they are a finisher or an opening blow rather than a main battery; stock carries over between engagements and is restocked at refit from the refit supplies, like PD rounds and rail slugs. The Tactical officer announces each launch ("Missiles away to starboard, Captain."). Missiles fired cost score as ammunition used. The scripted captains fire them at the biggest craft in range, and the balance bands hold with them in use.

### 5.5 Drive

- **Main drive:** thrust gives evasion (reduces enemy hit chance) and range control. Costs power and heat.
- **Attitude thrusters:** rotate the ship — to present a strong shield arc, to bring the spinal lance or broadside batteries to bear. Slow for a ship this size (~8 s for 90°).
- **FTL drive:** the player starts (and can cancel, losing the progress) the spool from the helm with a guarded switch. Spooling takes 60 s on Easy, 90 s on Normal and 120 s on Hard, at a large constant draw (30 PU) on its own bus line, the last in the default brown-out priority: without room made for it on the bus, a brown-out sheds it and the spool stalls. Less power spools proportionally slower. Each heavy hit during the spool (4 hull damage or more, after shields) sets it back by a fifth of the spool time. The Helm officer calls the spool starting, halfway, the final seconds and the jump. Completing the spool ends the engagement as a *withdrawal*: the end screen says so, the score has a smaller result award than a victory (150 against 500), no speed bonus and no rating, and is capped below the lowest score any victory can make (before the difficulty multiplier, a withdrawal scores at most 400 and a victory at least 500), and the campaign moves on through the refit with the damage carried as usual; in a skirmish a withdrawal ends the run.

### 5.6 Sensors

- **Passive** (the default): short warning time, coarse identification at first ("unknown contact, large"). Sensor bus power and damage set the detection range and identification speed.
- **Active:** longer detection range and faster identification at the same power — but every enemy now knows exactly where you are, raising incoming accuracy: a tuned share of every enemy miss chance (difficulty misses and evasive thrust) is lost while active, and enemy hits deal more damage (they find weak points), so going active costs hull on every difficulty. Target lock for our own weapons is not built yet.
- The player switches mode with the sensor control in the tactical plot's title bar or the **S** key; Tactical announces each switch ("Sensors going active, Captain."), mirrored in the transcript. Multipliers live in `sensorTuning.mode`.
- Sensor damage produces missing contacts on the plot; enemy jamming produces false ones (see the jammer, §6).

### 5.7 Life support and crew

- **Crew** (e.g. 480) are distributed across compartments. Crew effectiveness multiplies the performance of every system in a compartment.
- Life support can be throttled to free power. Oxygen and temperature drift over minutes, not seconds — a tempting loan that must be repaid.
- Casualties come from hits, fires, venting and gas suppression. Crew is the slowest resource to recover.

### 5.8 Damage control

The ship is divided into ~17 **compartments** on a schematic (bridge, reactor, engineering/drive, forward battery, aft battery, missile magazine, four shield generator rooms, PD clusters, sensors, life support plant, crew decks, hangar).

The **missile magazine** sits beside the forward battery and under the bridge (joined to both), holds the launchers' missile stock and has a crew of 10. It is armoured deep in the hull, so a hit on the bow strikes it only rarely (its compartment hit weight is a fifth of the other bow compartments'); fire more often reaches it by spreading from next door, or starts there when the heat sink runs hot. A save from before the magazine existed loads it at full crew and undamaged.

Damage events:
- **System damage:** a system loses efficiency or goes offline until repaired.
- **Fire:** grows over time, spreads to adjacent compartments, damages systems, kills crew. Fire in the magazine starts a **cook-off** countdown (40 s), shown in the magazine's box on the schematic. It runs while the fire burns; putting the fire out by DC team, flooding or venting stops it, and a later fire starts it afresh. If it reaches zero the magazine detonates and the ship is lost. Damage Control calls the start ("Magazine cook-off in forty seconds, Captain."), the final seconds (ten and five) and the fire going out; the lines are in the transcript. The competent scripted captain sends his first DC team to a cooking-off magazine before any other fire.
- **Hull breach:** the compartment decompresses; crew inside must reach a pressure door.
- **Boarders:** a boarding tender that docks (§6) puts its boarders (8) into the compartment nearest the arc it docked on: the sensor bay on the bow, crew deck A to starboard, crew deck B to port, engineering astern. Boarders are a count per compartment. Each second they kill crew there (0.15 a boarder) and damage its systems (0.08 % a boarder); the crew kill them back far more slowly (0.004 a crew member), so a crowded crew deck clears a small party but a sensor bay is overrun. DC teams sent to a boarded compartment fight the boarders before any fire there (a full team kills 0.16 a second, slower short-handed, unpowered or short of air) and lose members to them. Now and then (2 % a second) half the boarders in a room push on into a neighbour, through doors open on both sides, as fire spreads: sealing doors contains them. Venting or flooding a compartment kills its boarders with the crew still inside. Boarders in the missile magazine can set it alight (0.5 % a boarder a second), starting a cook-off. Boarders killed score as intercepts. The schematic outlines a boarded compartment in red dashes and shows `BOARDERS n`; a team fighting them shows `REPELLING BOARDERS`. Damage Control calls the pod attaching ("Boarders in engineering, Captain."), boarders moving on ("Boarders moving into the reactor room, Captain.") and a compartment cleared ("Boarders cleared from the reactor room, Captain."). Hold-back counts boarded compartments as it counts burning ones (a compartment both burning and boarded counts once).

Responses (each with a cost):

| Response | Speed | Cost |
|---|---|---|
| **DC team** (3–4 teams, move through corridors) | slow | Team may take casualties; team is unavailable elsewhere. |
| **Inert-gas flood** | medium | Anyone in the compartment not evacuated dies; system there is offline until cleared (by opening the doors, which flooding shuts). Puts the fire out; needs no system shut down. Guarded switch. |
| **Vent to vacuum** | fast | Compartment unusable until resealed; requires the system in it to be shut down first (e.g. *venting the engine room means taking the drive offline*). Guarded switch. |
| **Seal pressure doors** | instant | Stops spread, traps anyone inside. |

Flooding or venting the **magazine** also destroys half the stored missiles (rounded up) and takes the launchers offline (weapon status OFFLINE) until the compartment is cleared.

### 5.9 Trade-off catalogue (design targets)

These are the dilemmas the systems are built to produce. Each should occur naturally, not be scripted.

| Situation | Option A | Option B |
|---|---|---|
| Missile salvo inbound while a cruiser beams the port arc | Power PD lasers, starve port shield | Rotate starboard arc to the cruiser, let PD cannons (ammo) handle the salvo |
| Fire in engineering during an attack run | Vent it: drive offline, can't evade or rotate | Send DC teams: slow, casualties, fire may spread to the reactor |
| Carrier launching fighter waves behind a screen of frigates | Rotate and charge the lance at the carrier, taking frigate fire on a weak arc | Grind down frigates while fighter count rises |
| Heat sink at 90 % | Extend radiators (fragile, targeted) | Throttle weapons; or dump coolant now and have no panic button later |
| Need FTL out, but enemy battleship charging its main gun | Spool FTL (huge draw) with shields weakened | Fight on with full shields and hope |
| Sensors jammed | Go active (precise, but revealed) | Stay passive, accept phantom contacts |
| Crew short after casualties | Pull gunners into DC teams (batteries slow) | Leave fires burning longer |
| Magazine fire | Flood magazine with gas (lose missile crew + missiles offline) | Fight fire with teams and risk cook-off |

## 6. Enemy roster

One adversary faction (name TBD) with a consistent design language: dark, angular hulls with sparse, deep-red running lights. Every enemy type has a **signature** (how the player recognises it), a **threat** and a **counter**.

| Tier | Type | Signature | Threat | Counter / dilemma |
|---|---|---|---|---|
| Swarm | **Hornet drones** | dozens of tiny contacts | Peck shields, saturate PD | PD cannons; lasers burn power |
| Swarm | **Fighters** | wing formations | Guns at close range; strafing radiators and PD clusters is a later step | PD; retract radiators |
| Swarm | **Torpedo bombers** | slow, heavy fighters | Shield-piercing torpedoes | Kill before launch, or PD the torpedoes late |
| Munition | **Missile salvo** | fast closing tracks | Standard warheads | PD, decoys |
| Munition | **Torpedo** | slower, tougher tracks | Shield-piercing warhead: bleeds through a full-strength arc far more than a missile | PD (needs longer on each), rotate a strong arc |
| Munition | **MIRV missile** | splits at 20 km | One track becomes six | Kill before split, or saturate PD |
| Munition | **EMP warhead** | — | Knocks out a compartment's systems | Shields on the arc |
| Light | **Corvette** | fast, erratic | Lays mines, harasses radiators | Rail batteries; ignore at your peril |
| Light | **Frigate** | missile boat | Sustained salvos | Rail/missiles |
| Light | **Destroyer** | high-speed run | Torpedo runs | Rotate a strong arc; kill on approach |
| Medium | **Cruiser** | beam bloom on plot | Drains one shield arc continuously | Rotate, boost the drained arc, focus fire |
| Medium | **Jammer** | plot noise, phantom contacts | Degrades sensors and PD accuracy | Active sensors; prioritise kill |
| Medium | **Boarding tender** | docking approach | Attaches pods; boarders fight compartment-by-compartment | Kill on approach; seal doors; vent occupied compartments |
| Heavy | **Carrier** | launch flashes | Endless fighter waves until killed | Lance it — but it sits behind escorts |
| Heavy | **Siege monitor** | outside weapon range | Long-range artillery | Close distance with drive (power & heat) |
| Heavy | **Battleship** | jump flash, huge return | Heavy kinetics + telegraphed main-gun charge | Present strongest arc, evade, or lance first |
| Boss | **Dreadnought** | — | All of the above | Campaign finale |

Every enemy type has a **movement behaviour** in its data, and movement rules use the behaviour, never the enemy kind. Each closes to its standoff range; then drones and fighters **orbit** the ship (so every PD quadrant gets work), cruisers **flank** slowly towards the weakest shield arc, frigates **fall back** a set distance when hit and close again, destroyers make **attack runs** (from their run range they close fast on one arc, launch torpedoes at the end of the run, then break off, swinging round the ship as they open the range, and come in again on another arc), and missiles, torpedoes, battleships and carriers **approach and hold**. Tactical calls each attack run and each torpedo launch. Engagement 4 is the first to field a destroyer. The plot draws a threat vector ahead of every moving contact.

**Boarding tender.** A medium-tier craft (hull 14, threat cost 12) with a light gun for the last of its approach and the **dock** movement behaviour: it closes straight in to contact range (250 m) on whichever arc it comes in on, attaches a boarding pod and is spent, putting its boarders (8, in its enemy data) aboard (§5.8). A tender destroyed before it docks puts no one aboard and counts as a kill; one that docks is not a kill. Inside 16 km it starts its docking approach, which Tactical calls ("Enemy boarding tender to port closing to dock, Captain."). It has its own glyph (a stubby hull pushing a pod ahead, clamps open) and plot label `TENDER`. Skirmish rounds field tenders like other medium-tier types; the campaign does not yet.

**Jammer.** A medium-tier craft with a light self-defence gun; its threat is electronic warfare, set by the `jamming` block in its enemy data (range, phantom interval and cap, PD and identification penalties). While a jammer has the ship inside its jamming range (the strongest one in range sets the effects):

- **Phantom contacts** appear near the bearings and ranges of real, detected contacts, drifting like the contact they mimic. On the plot they look like any unknown contact. Sensors see through each one over time (faster with more sensor power, slower while jammed); it is then marked **false** (a struck-out ring labelled `FALSE`) for a few seconds and removed. A phantom also vanishes, unmarked, once it flies where what it mimics never would: inside that kind's standoff range (impact range for a munition) or out beyond sensor range. Phantoms are presentation only: they cannot be shot and do not count towards victory.
- **PD effectiveness** drops by the jammer's PD penalty, so PD kills fewer missiles.
- **Identification** of real contacts slows by the jammer's identification penalty.

Active sensors let only a share of every effect through (`sensorTuning.mode.active.jamming`): fewer phantoms, unmasked sooner, and smaller PD and identification penalties. Killing the jammer ends the jamming. The jammer has its own glyph (a blunt hull with an emitter dish) and plot label `JAMMER`. Tactical calls jamming as it starts ("Jamming to port, Captain."), when it stops, and phantoms seen through ("False contacts to port, Captain."); the transcript mirrors them. The jammer first appears in engagement 4 through the *jammer and salvo* combination rule (§7).

**Carrier.** A heavy-tier capital ship that arrives as a set piece, dropping out of FTL with the capital-arrival cut-scene, then approaches and holds at a standoff range (26 km) beyond every escort's (battleships hold at 20 km) but inside the lance's 30 km reach. Her own guns are light; her threat is the `launch` block in her enemy data: the craft she launches (fighters), how many per launch (4), the interval (40 s, the first 8 s after she arrives) and an optional total capacity (16). Each launch is a wave the threat director brings in through its seeded spawning path, beside the carrier rather than at spawn range, and it is not paid for out of the threat budget: the fighters are part of her cost. Launches stop when she is destroyed; fighters already out stay and fight. Two lance hits kill her (hull 90 against 48 a shot), so the answer is to rotate the bow onto her through her escorts' fire. Tactical calls each launch ("Enemy carrier to port launching fighters, Captain."), and her destruction plays the enemy-destroyed cut-scene as a major warship. She has her own glyph (a long flight deck with an island) and plot label `CARRIER`. The skirmish director fields her as a set piece once a round's budget can carry her (round 5 on).

**Fighter.** A swarm-tier craft: tougher, faster and harder-hitting than a hornet drone, it orbits the ship and shoots with a gun at close range. Like drones, it is a job for PD; rails and missiles find it hard to hit. It has its own threat cost (so the skirmish director can also send fighters as paced waves), glyph (an X of swept wings) and plot label `FIGHTER`. Each one destroyed is a kill in the score. Strafing radiators and PD clusters specifically is out of scope for now.

## 7. Escalation and the threat director

- Each engagement has a **threat budget**. Each enemy type has a cost (in the enemy data, next to the type). The director spends the budget across **waves** whose timing overlaps.
- **Director inputs:** an engagement is described as a threat budget, an allowed **roster** (enemy types, each with an optional cap for the engagement, a per-wave limit and a weight), **set pieces** (waves pinned to a time, used for capital-ship arrivals and other scripted beats; paid for out of the budget first) and a **pacing profile** (phases in order, each a duration, a share of the remaining budget and a number of waves; a phase with no waves is a breathing space). The director spreads a phase's waves through it, picks each wave's enemy type and bearing with the engagement's seeded random stream, mixes the roster (no type twice running while another will do) and carries unspent budget forward. The same seed always gives the same battle. Scenarios may still list timed waves, alone or alongside the director (test scenarios do).
- **Difficulty** scales the paced budget, per-wave limits and set-piece escorts; capital ships are never added or removed.
- **Combination rules** make overlaps produce dilemmas rather than just more HP: e.g. *jammer + missile salvo* (PD accuracy falls exactly when it matters), *carrier + destroyers* (escort screen), *boarding tender during a fire* (DC teams stretched), *cruiser on one arc + bombers on the opposite arc*.
- **Combination-rule format:** each rule is data (`src/engine/data/combinations.ts`) with a **name**, a **budget cost**, an **earliest phase** (0-based index into the engagement's pacing profile) and its **parts**: enemy type, count, a bearing offset from the bearing the director draws for the combination, and optionally a spawn range. An engagement's director spec lists the rules it allows (`combinations`). When a paced wave falls in a phase at or after a rule's earliest phase and the phase's banked budget covers the cost, the director sends the rule instead of an ordinary wave, every part in the same tick; each rule is used at most once per engagement. The first rule, **cruiser crossfire**, sends a cruiser just outside its beam range with an 8-missile salvo 180° round from it, so a shield arc and the PD on the opposite side are pressed at once. Engagement 5 allows it. The second, **jammer and salvo**, sends a jammer already inside its jamming range with an 8-missile salvo 20° round from it, so PD accuracy falls exactly when the salvo arrives and phantoms crowd the plot around it. Engagement 4 allows it. The third, **screened carrier**, sends a carrier at 31 km, just outside lance range, with two destroyers 15° round from her at 22 km, already inside their run range, so their torpedo runs start as she closes and launches: turning the bow to lance her opens a flank to the torpedoes. The fourth, **boarding during a fire**, waits for a fire: it is allowed only while a compartment burns (a rule with `facesFire`), and it sends two boarding tenders from 10 km on the centre of the arc facing the fire (an arc whose boarding point is burning, or failing that an arc a burning compartment is exposed to; the drawn bearing picks between several). Unlike the others it does not replace a paced wave: from its earliest phase on, the director keeps its cost in hand from the paced waves and sends it the moment a fire burns, between waves or as one falls due (not while it is holding a wave back); if no fire comes, the last paced wave spends what was kept. Engagement 8 allows both, and the skirmish director allows every rule. Difficulty sizes combinations like everything else: each part's count (capital ships excepted, at least 1) and the rule's cost are scaled by the difficulty's enemy count multiplier, so Easy gets a smaller pair it can pay for and Hard a larger one.
- **Tuning to bands:** threat budgets and wave sizes are tuned against the balance bands (§4), not by feel alone. Missile waves are sized around what boosted PD can stop, so a captain who powers PD up takes a few leaks and one who doesn't is overwhelmed.
- **Pacing curve:** build → spike → breathing space → bigger spike, set by each engagement's pacing profile. The campaign's later engagements run longer than the early ones. **Hold-back:** on Easy and Normal the director holds its next paced wave while the player is overwhelmed, judged from observable state against the difficulty's tolerance (`campaignTuning.holdBack`): hull integrity below a fraction of what the ship entered the engagement with (damage carried in from earlier engagements doesn't count), at least a number of compartments burning, or the heat sink full and systems throttled; any one is enough. A hold lasts until the player recovers or the difficulty's longest hold runs out, and pushes the waves still to come back by as long. Set pieces keep their times. Hard never holds back. The director emits `waveHeld` when it starts holding and `heldWaveReleased` when it lets the wave go.
- **Early engagements** teach one system each (drones → PD; cruiser → shield arcs; fire → damage control; carrier → lance + rotation). By engagement 6–8, two concurrent threats are normal; by the late campaign, three or more.
- **Engagement 6, the carrier:** two frigates open the fight; at 40 s the carrier jumps in on a fixed bearing at 33 km, just beyond lance range, with two more frigates as her screen, and closes to her 26 km standoff while launching fighters. From then on two threats run at once: the carrier and her fighters, and the frigates with the paced drone and missile waves. Its pacing is build, spike (the carrier), a long breathing space, then a bigger spike of two waves; it runs about six minutes for the competent captain. The competent scripted captain ranks the carrier with the battleship, so it turns the bow and lances her. Launched fighters are part of the carrier's cost, not the budget.
- **Engagement 7, the boarding tender:** two frigates open and a cruiser comes in at 20 s; at 40 s the first boarding tender starts its docking run from 28 km on another bearing, while the guns are busy with the cruiser and frigates. A second cruiser arrives at 120 s, and at 250 s two more tenders run in on opposite bearings with the last, bigger spike of drones and missiles, so PD meets them as it meets the drones. Two threats run at once throughout: the warships and paced waves, and a tender to stop before it docks. Its pacing is build, spike, a long breathing space, then a bigger spike of two waves; it runs about seven minutes for the competent captain, longer than engagement 6. The competent scripted captain sends DC teams to boarded compartments together with burning ones, after a magazine cooking off. Killing a tender on its approach is the clean counter, and the scripted captain mostly manages it (PD stops most tenders in the last few kilometres); a tender docks now and then when PD is short of rounds after a hard engagement 6.
- **Engagement 8, the finale:** two frigates open and a boarding tender starts its run from 28 km at 45 s; the cruiser crossfire comes with the spike. After a two-minute breathing space the finale phase (150 s, four waves) opens with the screened carrier, then paced drones and missiles, with boarding during a fire as soon as a compartment burns. From the carrier's arrival three or more threats run at once: the carrier and her fighters, the destroyers' torpedo runs, the paced waves, and tenders on the burning side. It runs about seven and a half minutes for the competent captain, longer than engagement 7. Boarders don't hold up victory: the engagement is won once the waves are spent and no enemy craft are left. The campaign's final screen follows it. In the balance runs the competent captain still kills most tenders on their approach: on Easy and Normal none docked over the band seeds when this was tuned, on Hard a few do.

## 8. Presentation

### 8.1 Control room UI

See `docs/mockups/control-room.png`. Layout at 16:9:

- **Top: alert bar.** Alert state (Condition Green / Yellow / Red), engagement clock, announcer transcript ticker (last 3 lines, colour-coded by speaker).
- **Centre: tactical plot.** Top-down range rings with the ship at centre, four shield arcs drawn as coloured bands whose thickness = strength, contacts with type glyphs, threat vectors and time-to-impact, weapon assignment lines. This is where the eye rests.
- **Left: power & heat.** Reactor dial, battery and capacitor bars, a bus-bar panel of vertical sliders (one per system, headed by short labels) with a live *demand vs supply* meter, brown-out priority list, heat sink gauge, radiator toggle.
- **Right: weapons & shields.** One compact row per weapon group (status, ammo, target), all visible at once; selecting a row shows that group's controls (auto-mode selector, assign/clear) beneath the list. Shield arc quadrant control.
- **Bottom: ship schematic.** Compartment map coloured by state (fire, breach, gas, damage), crew counts, DC team tokens you drag between compartments; guarded switches for vent/flood.
- **Bottom-right: helm.** Heading dial, thrust and drive switch, with the cinematics setting beneath. Weapons, shields, helm and cinematics stack in one right-hand column.
- **Fit.** At 1024×768, 1280×720 and 1920×1080 every panel fits its space with nothing to scroll, and no text is smaller than 11 px at 1280×720. The scaled SVG drawings are judged by drawn height instead: no plot or schematic label is drawn under 9 px tall at 1280×720 (the plot's labels grow as the plot shrinks; at 1024×768 only the plot is held to this, as the schematic is too small there). Each schematic compartment shows its name, its fire or damage, and its pressure doors' marker when they are shut or else its crew.
- **Camera feed.** A picture-in-picture inset in the tactical plot's bottom-right corner for minor cut-scenes (§8.3). It appears only while a scene plays, with a red LIVE light, a border flash and a burst of static, so the player notices it without looking away from the plot.
- **In-game menu.** Esc or the small Menu button at the alert bar's top-right opens it: Resume, Restart engagement (from the condition the ship entered it in) and Abandon to title (saved progress kept), the last two after a confirmation. The simulation pauses while it is open on every difficulty; this is a menu, not the tactical pause. During a full-screen cut-scene Esc only skips the scene.

Aesthetic: physical military hardware, not a flat web dashboard. Dark gunmetal panels, backlit legends, amber and cyan phosphor displays, guarded toggle switches with flip covers, slight CRT bloom. The room's lighting changes with alert condition (red alert washes the frame red; brown-outs flicker the backlights).

Interaction: everything is mouse-operable; every common action has a keyboard shortcut (e.g. `1–4` select shield arc, `Shift+1–4` to boost it). Speed matters late game.

### 8.2 Cut-scenes

Rendered in real time in 3D (Three.js) from the live simulation state: the camera is placed by a *shot template* and pointed at real entities. The missile you see die is the missile that died.

| Event | Shot | Intent |
|---|---|---|
| Capital ship arrival | Silence, low drone; jump flash far off; slow push-in as the hull slides across the stars; running lights come on one by one; announcer line | **Dread** |
| Last-second PD intercept | Chase cam on the missile, PD tracer streams converging, detonation metres from our hull, debris rattling across armour | **Relief** |
| Enemy destroyed | Orbit cam; internal explosions, hull breaks apart, reactor flash | **Triumph** |
| Spinal lance fires | Over-the-shoulder along our hull; capacitors glowing; beam; impact | **Power** |
| Major hit on us | Interior camera; lights fail, decompression, debris | **Fear** |
| Carrier launch | Fighters pouring from launch bays | **Escalation** |
| Boarding pods attach | Pods clamping onto our hull | **Violation** |

### 8.3 Cut-scenes vs control time

A cut-scene must never cost the player control time. Rules:

- **Major events** (capital arrival, our major hit, capital kill): full-screen, 3–6 s, simulation slowed to ~10 % while playing. Skippable with any key.
- **Minor events** (routine kills, intercepts): shown in the **camera feed** inset on the tactical plot at full speed; the player can glance or ignore.
- **Queue and priority:** at most one full-screen scene per ~20 s; lower-priority events downgrade to the camera feed or are dropped.
- Player setting: *cinematics full / reduced / feed only*.

### 8.4 Sound

- **Bridge ambience** tracks ship state: reactor hum pitch follows output, ventilation fades as life support is throttled, the hull creaks when hit.
- **SFX:** tactile switch clunks, guarded-cover flips, PD rattle muffled through the hull, alarm tones distinct per alarm class (fire, breach, collision warning, incoming).
- **Music:** adaptive stems layered by intensity; drops to near-silence for capital-ship arrivals.
- **Announcer:** see §8.5.

### 8.5 Voice announcements

- Multiple officer voices, each owning a domain: **Tactical** (contacts, weapons), **Engineering** (power, heat, reactor), **Damage Control** (fires, breaches, casualties), **Helm** (manoeuvres, FTL). Voice identity tells the player the category before the words do.
- **Pre-generated neural TTS clips**, assembled at runtime from fragments: `[contact type] + [bearing] + [range/state] + [address]`, e.g. *"Enemy cruiser" / "off the starboard bow" / ", Captain."* Several takes per fragment to avoid repetition; urgency variants (calm / urgent) chosen by situation.
- **Priority queue:** critical lines interrupt routine ones; stale lines (the threat already resolved) are dropped.
- Radio/intercom processing via Web Audio (band-pass, light saturation) for consistency between fragments.
- Every line is mirrored in the transcript ticker (accessibility; also lets players play muted).

## 9. Technical architecture (proposed)

- **Browser, TypeScript (strict), Vite.** See ADR 0001.
- **Simulation core:** pure TypeScript, deterministic, fixed tick (20 Hz), seeded RNG, no DOM. Runs headless for tests and balance simulations. 2D plane for gameplay; altitude is cosmetic in cut-scenes.
- **Event bus:** the simulation emits domain events (`ContactDetected`, `MissileIntercepted`, `ShipDestroyed`, `FireStarted`, …). Presentation layers subscribe:
  - **UI** (DOM + SVG/Canvas) renders state snapshots.
  - **Cut-scene director** (Three.js) picks shot templates by event priority. See ADR 0002.
  - **Announcer** composes and queues voice lines. See ADR 0003.
  - **Audio mixer** (Web Audio) drives ambience and SFX.
- **Testing:** unit tests on simulation rules; headless scripted engagements to check balance (e.g. "a passive player loses engagement 3 within 4 minutes"); Playwright for UI-level critical flows.

## 10. Scope for the first playable

- Systems: reactor, bus with brown-out priority, heat with radiators, 4 shield arcs, rail batteries, PD cannons, spinal lance, attitude/drive, fire + DC teams + venting.
- Enemies: drones, missile salvo, frigate, cruiser, battleship.
- Cut-scenes: capital arrival, PD intercept, enemy destroyed, major hit on us (a hit that takes at least 5 % hull after shields).
- Announcer: Tactical and Damage Control voices, ~150 fragments.
- 8 engagements with a rising threat budget, ending with the engagement 8 finale and the campaign's final screen.

## 11. Open questions

1. Enemy faction identity and name; is there a story wrapper, or is it pure survival?
2. ~~Campaign vs endless survival mode (or both)?~~ Both: the campaign, plus skirmish mode (§4) for play beyond it.
3. Which TTS service for voice generation (licensing for redistribution of generated audio must allow shipping in a game)?
4. Target input: mouse + keyboard only, or also touch/tablet?
5. Does the player ever see the ship's exterior outside cut-scenes (e.g. a 3D tactical view toggle), or is the control room the only view?
