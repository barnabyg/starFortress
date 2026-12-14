# Star Fortress

Command the battleship _Star Fortress_ from her Combat Information Centre. You don't fly the ship; you run it. You route reactor power, assign weapons, angle shield arcs, send damage-control teams and listen to your officers. Threats keep coming out of the dark, problems compound, and sooner or later saving the ship means choosing what to give up. When something big happens, a short real-time cut-scene of that exact event plays, rendered from the live simulation.

![The control room at Condition Red: a hornet drone swarm on the tactical plot, fires in the hangar and Engineering, and the reactor running hot](docs/images/screenshot.png)

It runs in the browser and is written in TypeScript, with Three.js for the cut-scenes.

## Play

You need [Node.js](https://nodejs.org/) 24 or later.

On Windows, double-click `run.bat`. It installs dependencies on first run, starts the game server and opens the game in your browser.

Or from a terminal:

```powershell
npm.cmd ci
npm.cmd run dev -- --open
```

From the title screen, start the **campaign** (eight engagements, with a refit between each) or a **skirmish** (endless rounds of rising difficulty, scored), on Easy, Normal or Hard. Easy also allows a tactical pause.

## Development

| Command | Does |
| --- | --- |
| `npm run dev` | Dev server with hot reload |
| `npm run build` | Production build into `dist/` |
| `npm run test` | Unit, engine and balance tests (Vitest) |
| `npm run test:e2e` | End-to-end tests (Playwright) |
| `npm run lint` / `typecheck` / `format` | ESLint, `tsc`, Prettier |
| `npm run verify` | Every gate CI runs, in the same order |

Add `?mute=1` to the URL to run the game silently.

Source is under `src/`: `engine` (the simulation), `scenarios` (campaign data and balance bands), `ui`, `cutscenes`, `audio` and `announcer`.

## Documentation

- [Game design document](docs/design/game-design.md): systems, enemies, escalation and presentation
- [Glossary](GLOSSARY.md): the game's terms
- [Architecture decisions](docs/adr/)
- [Mock-ups](docs/mockups/README.md): early concept images of the control room and cut-scenes

## Shared project hygiene

Codex and Claude Code share the [review policy](.hygiene/config.json). Only the registered clone runs automatic reviews. Keep one publishing clone per repository. After five qualifying closures, the next startup or resume can launch an audit. Use the shared project-hygiene runner with `status` to inspect pending work.
