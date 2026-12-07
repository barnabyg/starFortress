# 1. Browser game in strict TypeScript

Date: 2026-12-07. Status: accepted.

## Context

The game is mostly a dense control-panel UI with short 3D cut-scenes and heavy use of audio. Candidates were the browser (TypeScript), Godot 4 and Unity.

## Decision

Build for the browser in TypeScript with `strict` enabled, bundled with Vite. Control panels use DOM/SVG/Canvas; cut-scenes use Three.js; audio uses the Web Audio API.

## Consequences

- Control-panel UI is cheap to build and style with HTML/CSS; iteration is fast; runs on any desktop OS.
- Cut-scene fidelity is bounded by WebGL; no engine timeline editor, so shots are authored in code.
- A desktop build later means wrapping (Tauri/Electron), not porting.
- The simulation can be unit-tested headlessly in Node.
