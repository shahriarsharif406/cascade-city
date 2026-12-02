# Design: City Scene and UI

## Overview
Vanilla Three.js view + small DOM overlays, glued by a controller over the `AppBus`. The scene never imports engine/agents; the controller (src/ui/controller.ts) is the only place that calls `EngineAPI` and `AgentCouncilAPI`.

```
URL --decodeLinkState--> controller --engine.generateCity/evaluateBaseline--> frames
controller --scene.mount/applyFrame/playCascadeEvent/setPlanPreview--> SceneAPI
controller <--bus: node:toggle, node:click, timeline:tick, plan:select, plan:compare--> ui/*
controller --council.deliberate()--> paced 'agents:message' --> ui/agentLog + scene.highlightNodes
```

## Modules
| Path | Responsibility |
|---|---|
| `src/scene/index.ts` | `createScene(): SceneAPI` |
| `src/scene/renderer.ts` | WebGLRenderer, ACES tone mapping, sRGB, PMREM env, resize, quality tiers |
| `src/scene/sky.ts` | `three/addons/objects/Sky.js` golden-hour sun, hemisphere + directional light, soft shadows |
| `src/scene/terrain.ts` | ground with subtle height noise, river from `terrain.water` (`Water` shader or animated normal map), parks |
| `src/scene/vegetation.ts` | instanced trees (2-3 species, trunk + layered crowns), seeded scatter avoiding footprints/roads |
| `src/scene/buildings/*.ts` | one builder per `NodeKind`, returns `THREE.Group` with `userData.nodeId`; districts = clusters of instanced towers with emissive windows |
| `src/scene/links.ts` | dependency arcs (tube/line2), pulse shader along arcs |
| `src/scene/fx.ts` | shockwave rings, sparkles, backup ring gauges, camera shake |
| `src/scene/crews.ts` | crew vehicles (utility trucks) moving along road polylines |
| `src/scene/camera.ts` | OrbitControls limits, `playShot`, `focusNode` easing |
| `src/scene/picking.ts` | raycast on node groups, hover outline |
| `src/scene/layout.ts` | pure helpers (testable in Node) |
| `src/ui/controller.ts` | state machine: idle -> cascading -> deliberating -> comparing; playback loop |
| `src/ui/rails/*.ts` | agentLog, plansPanel, compareView, timeline, kpiChips, nodeChip, settingsDrawer |
| `src/ui/tokens.ts` | palette + status colour map (mirrors CSS vars) |

## Status colour map (tokens in design-style.md)
operational = turquoise glow, on_backup = gold, backup_low = orange pulse, down_dependency = coral desaturated, failed = coral + smoke, repairing = cyan scan ring.

## Correctness properties (Coder B, `tests/scene/`)
- **P18 Layout sanity.** For generated cities, scene layout helpers place every node mesh within extent and with no overlapping footprints/trees-in-buildings.
- **P19 One pickable object per node.** Building the scene graph in Node (no WebGL) yields exactly one `userData.nodeId` group per city node.
- **P20 applyFrame idempotent.** Applying the same frame twice gives the same per-node visual state map; `setTimeline(t, frames[t])` after any sequence equals a fresh `applyFrame(frames[t])`.

## Demo support
`playShot('reveal')`, `focusNode(heroSubstation)`, cascade stagger, plan preview slots A/B, and the scrubber cover the storyboard in HANDOFF.md.
