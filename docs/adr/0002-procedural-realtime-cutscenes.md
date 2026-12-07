# 2. Cut-scenes are real-time 3D rendered from simulation state

Date: 2026-12-07. Status: accepted.

## Context

Cut-scenes must show *the specific event the player caused* (the missile that was intercepted, the cruiser that was killed). Pre-rendered video cannot do that. Options were real-time 3D with procedural geometry, stylised 2D vector, or real-time 3D with imported models.

## Decision

Cut-scenes are rendered in real time with Three.js from the live simulation state. A cut-scene director chooses a *shot template* per event and places the camera relative to the real entities involved. Ships are built from procedural/low-poly geometry with emissive detailing, bloom and particles; no external art pipeline is required to start.

## Consequences

- Every scene is unique and truthful to gameplay.
- Visual quality depends on lighting, post-processing and particle work rather than model detail.
- The asset path stays open: glTF models can replace procedural hulls later without changing the director.
- The simulation must expose enough state (positions, headings, damage) for the director to frame shots.
