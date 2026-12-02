# Hand-off: two parallel coders

Read first: `ARCHITECTURE.md`, `src/contracts/` (especially the tick algorithm header in `sim.ts`), your specs under `.kiro/specs/`, `.kiro/steering/`.
Never edit `src/contracts/**`; log requests in `CONTRACT_CHANGES.md` and keep working with a local adapter.

Both: keep `npm run typecheck && npm test && npm run build` green at every commit-sized step.

## Coder A: engine + agents + scenarios + tests
**Deliverables**
1. `src/engine/` implementing `EngineAPI` and `Simulation` exactly as specified (tasks: `.kiro/specs/cascade-engine/tasks.md`).
2. `src/agents/` implementing `createCouncil(engine)` with the 5 strategies, Verifier rules R1-R12, Reviewer Pareto ranking (`.kiro/specs/agent-planner/tasks.md`).
3. `src/scenarios/index.ts` presets: `calm`, `substation_out` (hero: one substation whose loss stops a pump AND puts a hospital on generator AND drops 3+ telecom towers to battery), `telecom_blackout`, `double_hit`.
4. Property tests P1-P5, P7-P17 in `tests/property/`, fixtures + regressions in `tests/unit/`.

**Acceptance**
- `npm run test:pbt` green with `FC_RUNS=1000`, < 60 s with default runs.
- Medium city: 48 h evaluation < 15 ms; full deliberation < 1.5 s (unit perf tests).
- `substation_out` baseline shows, within 48 h: a cascade depth >= 3, at least one `backup_exhausted` at a hospital or telecom tower, and the best verified plan beats baseline on personHoursLost by >= 30% (tune generation/preset, not the rules).
- At least one heuristic plan is NOT the Reviewer's pick, and the Reviewer explains the trade-off with numbers (the "debate" moment).

**Verify**
```bash
npm run typecheck && npm run test:pbt && npm test
FC_RUNS=1000 npm run test:pbt
```

## Coder B: scene + UI + controller
**Deliverables**
1. `src/scene/` implementing `SceneAPI` (tasks: `.kiro/specs/city-scene/tasks.md`), golden-hour realistic look per `design-style.md`.
2. `src/ui/controller.ts` + rails/chips: agent log, plans panel with verified badges, compare view, timeline scrubber, KPI chips, node chip with switch toggle, disclaimer chip, settings drawer (quality, reduced motion, optional BYO-key narration off by default).
3. URL link state via `encodeLinkState`/`decodeLinkState` + `history.replaceState`.
4. `tests/scene/` P18-P20 (Node-only, no WebGL).

**Until the engine lands:** build `src/ui/mockEngine.ts` returning a hand-made 12-node city and scripted frames that match the contracts; swap to `createEngine()` when Coder A's task 8 is done; delete the mock before submission.

**Acceptance**
- 1440x900: >= 60% of the viewport is clear 3D; rails collapse; nothing covers the city centre.
- >= 50 fps at 1080p in `medium` quality on integrated graphics; no console errors.
- Every storyboard beat below is reachable with one click/keypress, and the URL reproduces the state after reload.
- No dark navy anywhere; no alcohol imagery; disclaimer always visible.

**Verify**
```bash
npm run typecheck && npm test && npm run build && npm run preview
```

## Demo storyboard (3:00) - the scene/UI must support each beat
| Time | Beat | Needs |
|---|---|---|
| 0:00-0:10 | **Hook / city reveal.** Golden-hour orbit-in over river, trees, skyline. Title chip. VO: "Every city runs on hidden dependencies." | `playShot('reveal')`, realistic terrain, brand chip |
| 0:10-0:30 | **Flip the switch.** Click hero substation -> node chip -> "Switch off". | picking, node chip, `node:toggle`, `focusNode` |
| 0:30-1:00 | **Cascade wave.** Shockwave, pulses travel substation -> pumps -> towers -> districts; hospital ring gauge turns gold; telecom towers go orange then coral; traffic signals dark; KPI "people without water" climbs. Speed 4x. | `playCascadeEvent` stagger, ring gauges, district dimming, KPI chips, playback speed |
| 1:00-1:40 | **Agents debate.** Left rail: Analyst findings -> Planner proposes 5 plans -> Verifier stamps each (one rejected, shown with rule id) -> Reviewer recommends and states the trade-off. Scene highlights refs. | paced agent log, `highlightNodes`, verified/rejected badges |
| 1:40-2:15 | **Compare two plans.** "Most people first" vs "Hospitals first": A cyan / B coral routes, two-line people-served chart, delta table (person-hours vs ICU bed-hours). Toggle which timeline the city shows. | `setPlanPreview` slots, compare view, `plan:compare` |
| 2:15-2:35 | **Cascade Replay.** Drag the scrubber back and forth through the recovery; crews drive, lights come back. Copy the share link, open in new tab -> identical state. | scrubber `setTimeline`, crew vehicles, link state |
| 2:35-3:00 | **Proof slide.** Terminal: `npm run test:pbt` (P1-P17 green, 1000 runs), Kiro specs/hooks/agents tree, disclaimer. VO: "Every plan you saw was verified against the simulation." | (recorded outside the app) |
