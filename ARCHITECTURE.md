# Architecture

## Layers
```
src/contracts/   types + tiny pure helpers (FROZEN, architect-owned)
src/engine/      pure deterministic simulator          (Coder A)
src/agents/      pure deterministic agent council       (Coder A)
src/scenarios/   curated demo presets                   (Coder A)
src/scene/       Three.js view, implements SceneAPI     (Coder B)
src/ui/          controller + DOM rails/chips           (Coder B)
src/main.ts      boot                                   (Coder B)
```
Import rules (enforced by review + the `reviewer` Kiro agent):
- `engine`, `agents`, `scenarios` -> may import only `contracts` (and each other: agents -> engine is NOT allowed; agents receive an `EngineAPI` instance).
- `scene` -> only `contracts` and `three`.
- `ui` -> `contracts`, `engine`, `agents`, `scenarios`, `scene`. `src/ui/controller.ts` is the only wiring point.

## File ownership
| Path | Owner | Notes |
|---|---|---|
| `src/contracts/**` | Architect | Read-only for coders. Change requests -> `CONTRACT_CHANGES.md` |
| `src/engine/**`, `src/agents/**`, `src/scenarios/**` | **Coder A** | |
| `tests/unit/**`, `tests/property/**`, `tests/support/**` | **Coder A** | Architect seeded `p6-link-roundtrip`, `contracts.test.ts`, `arbitraries.ts` |
| `src/scene/**`, `src/ui/**`, `src/main.ts`, `src/styles/**`, `public/**`, `index.html` | **Coder B** | |
| `tests/scene/**` | **Coder B** | Node-only scene-graph tests (P18-P20) |
| `.kiro/specs/<feature>/tasks.md` | feature owner ticks boxes | cascade-engine + agent-planner = A, city-scene = B |
| `KIRO_USAGE.md` | both (append to your section) | |
| `README.md`, `package.json`, configs | Architect / user | ask before adding dependencies |

## Key contracts
- `CityGraph` (`city.ts`): 10 node kinds, layered ranks (DAG by construction), CNF requirements (`requires: RequirementGroup[]`, AND over groups, OR within `anyOf`), `road` is a soft resource (only slows crews), built-in backups (`generator`/`battery` cover power, `reservoir` covers water), `RepairSpec` (ticks, cost, skill). Sizes: small 24, medium 53, large 79 nodes.
- Time (`time.ts`): 15-min ticks, 48 h default horizon -> 193 frames.
- `Scenario` (`scenario.ts`): seed, size, initial failures, crews (skills), budget/generators/fuel, horizon, plan start tick + URL `encodeLinkState`/`decodeLinkState`.
- Simulation (`sim.ts`): normative tick algorithm in the header comment; `SimState` (JSON), `SimEvent` union, `TickFrame`, `SimMetrics` with exact definitions.
- Plans (`plan.ts`): `Plan` with claimed metrics, `RULES` R1-R12, `PlanEvaluation` (metrics, frames, crew assignments, violations), `PlanVerdict`, `PlanComparison`.
- Agents (`agents.ts`): `AgentMessage{id,from,to,kind,payload,ts,tick}` discriminated by payload kind; `AgentCouncilAPI.deliberate()` is a sync generator; optional `NarrationProvider`.
- `EngineAPI` / `Simulation` (`engine-api.ts`), `SceneAPI` (`scene-api.ts`), `AppBus` + `AppEvents` (`bus.ts`), `createRng`/`deriveSeed`/`stableHash` (`rng.ts`).

## Runtime flow
1. Boot: `decodeLinkState(location.search)` -> `engine.generateCity` -> `scene.mount` -> `playShot('reveal')`.
2. Baseline: `engine.evaluateBaseline` -> frames -> bus `timeline:ready` -> playback/scrubber.
3. Toggle: `node:toggle` -> controller edits `scenario.initialFailures` (normalized) -> recompute baseline -> replay from tick 0 -> `link:update`.
4. Council: controller iterates `council.deliberate({city, scenario, frame})`, pacing `agents:message`; on return emits `agents:done`.
5. Select / compare: `engine.evaluatePlan` results (already in verdicts) -> `scene.setPlanPreview` + timeline switch; `engine.comparePlans` for the delta table.

## Why this shape
- Pure engine + frames means the scrubber, compare mode, share links and the Verifier all reuse one deterministic code path.
- Contracts first lets two coders work in parallel without guessing.
