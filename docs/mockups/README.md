# Mock-ups

Concept images for the [game design document](../design/game-design.md). They are static stills, not game code: the control room is HTML/CSS/SVG and the cut-scene frames are painted with Canvas 2D to approximate what the real-time Three.js cut-scenes (ADR 0002) should look like.

| Image | Shows |
|---|---|
| [`control-room.png`](control-room.png) | The control room mid-engagement at Condition Red: reactor in overdrive, a cruiser beaming the starboard arc, a six-missile salvo inbound, a drone swarm unengaged, a fire in Engineering with the drive offline, and an unknown very large contact appearing at the edge of the plot. |
| [`cutscene-capital-arrival.png`](cutscene-capital-arrival.png) | *Dread.* An enemy battleship slides out of a jump rift over the camera; its running lights are still coming on. |
| [`cutscene-pd-intercept.png`](cutscene-pd-intercept.png) | *Relief.* Point defence kills a missile 38 m off the hull; fragments rake the armour while a second missile is still inbound. |
| [`cutscene-enemy-destroyed.png`](cutscene-enemy-destroyed.png) | *Triumph.* The spinal lance breaks the cruiser's back and its reactor goes. |

Each cut-scene frame is letterboxed at 2.39:1, with the speaking officer and line in the lower bar, as the announcer subtitles would appear.

## Re-rendering

Edit the `.html` file, then from Git Bash:

```bash
docs/mockups/render.sh                  # all mock-ups
docs/mockups/render.sh control-room     # one
```

It uses headless Microsoft Edge at 1920×1080; set `BROWSER_BIN` to use Chrome instead.
