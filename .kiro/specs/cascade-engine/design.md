# Design: Cascade Engine

## Overview
A pure, deterministic, discrete-time simulator over a layered dependency DAG. 15-minute ticks, 48 h default horizon (193 frames). No flow/capacity model on purpose: binary supply with AND-of-OR requirements keeps every rule checkable by property tests, which is the point of the product (rigor you can see).

## Modules (all under `src/engine/`, owner Coder A)
| Module | Responsibility |
|---|---|
| `generate.ts` | `generateCity(seed,size)`: layout, wiring, backups, repair specs, names, terrain |
| `validate.ts` | `validateCity(city)`: all `CityValidationIssue` codes |
| `graph.ts` | indexes (id -> node, providers, dependants), `downstreamOf`, `longestDependencyPath` |
| `simulation.ts` | `Simulation` class/closure: tick algorithm from `sim.ts`, frames, snapshots, log |
| `metrics.ts` | incremental `SimMetrics` accumulation, pure `metricsFromFrames(frames, city)` |
| `plans.ts` | `evaluatePlan`, `evaluateBaseline`, static rule checks R1-R9, `comparePlans` |
| `index.ts` | `createEngine(): EngineAPI` wiring only |

## Data flow
```
seed,size --generateCity--> CityGraph --createSim(scenario)--> Simulation
   UI/controller: applyPlan(actions) / step() / runToEnd() --> TickFrame[] --> bus 'timeline:ready'
   Agents: evaluatePlan(city, scenario, plan) --> PlanEvaluation (fresh sim each time)
```

## Generation algorithm (sketch, must stay deterministic)
1. `rng = createRng(deriveSeed(seed,'city'))`. Place districts on a jittered grid inside 70% of extent; leave one band for a river (`terrain.water`) and 2-4 parks.
2. Plants (power, water) on the outskirts; substations at k-means-ish centroids of districts (deterministic Lloyd, 5 iterations, initial centroids by rng); pumps between water plant and towers; towers near district clusters; hospitals/fire stations near population centroids; telecom towers spread by farthest-point sampling; traffic signals at road junctions.
3. Wiring by nearest providers (Euclidean, ties by id): district power = 1-2 nearest substations, water = 1-2 nearest towers, road = nearest traffic cluster. Substation power = nearest plant (+ second plant with p=0.5). Water plant power = nearest substation. Pump = power(nearest sub) + water(water plant). Tower = water(1-2 nearest pumps), reservoir 6-10 h. Hospital = power(nearest sub, plus the 2nd nearest with p=0.5 - at least one hospital must have a single feed so the hero preset can drain its generator) + generator 8-14 h, water(nearest tower) + reservoir 4 h, road. Fire station = power + generator 24 h, telecom (2 nearest towers), road. Telecom = power(nearest sub) + battery 2-5 h. Traffic signals = power(nearest sub) + battery 0.5-1 h on half of them.
4. Repair specs by kind (ticks / cost): plant 32/300, substation 12/120, water plant 24/200, pump 8/80, tower 10/90, telecom 6/60, traffic 3/20, hospital 16/150, fire 8/60, district 6/40. Skill = `KIND_META.defaultSkill`. Jitter +-20% with rng, rounded.
5. Names from a neutral, global word list (e.g. "Riverside", "Cedar", "Harbor", "Summit") - no country-specific places.

## Tick algorithm
Normative text lives in the `src/contracts/sim.ts` header. Engine code must cite step numbers in comments.

## Correctness properties
Each property has a test file `tests/property/pNN-*.test.ts` whose header cites it. fast-check, `FC_PARAMS` from `tests/support/arbitraries.ts`.

- **P1 Requirement soundness.** For every frame and node: `operational` => all hard groups satisfied; `on_backup` => every unsatisfied hard group is covered by a backup that had remaining > 0 at the start of the tick; `down_dependency` => some hard group is unsatisfied and uncovered; `failed` <=> damaged. *(R2.2-R2.4, R3.1)*
- **P2 No spontaneous healing.** `damaged` goes true -> false only on a tick containing `repair_completed` for that node. *(R4.4)*
- **P3 Determinism.** Same `(city, scenario, log)` => deep-equal frames, events, metrics; `generateCity` deterministic. *(R1.2, R6.1)*
- **P4 Backups drain monotonically.** `0 <= remaining <= capacity`; remaining never increases except on a tick with `refueled`/`generator_deployed` for that node. *(R3.3)*
- **P5 Verified plans reproduce their claims.** If a verdict is `verified` then `metricsEqual(plan.claimed, evaluatePlan(plan).metrics)`. *(agent-planner R3; engine side: evaluatePlan is pure - two calls are equal)*
- **P6 Link round-trip.** `decodeLinkState(encodeLinkState({scenario:s})).scenario` equals `normalizeScenario(s)`. *(R7.1)* - implemented, `tests/property/p6-link-roundtrip.test.ts`.
- **P7 Cascade depth is bounded.** Every `cascade_failure.depth <= longestDependencyPath(city) <= MAX_KIND_RANK`. *(R2.4)*
- **P8 Generated cities are valid.** `validateCity(generateCity(seed,size))` is empty and counts match. *(R1.1-R1.7)*
- **P9 Monotone benefit (expected).** With unlimited budget, appending one valid repair to the end of a crew queue never lowers `peopleServedOverTime[t]` for any t. If fast-check finds a counterexample, keep the shrunk case as a regression test and document the model reason in this file.
- **P10 Metric consistency.** `frames.length === horizonTicks+1`, `0 <= served <= totalPopulation`, `personHoursLost` equals the formula recomputed from frames. *(R5)*
- **P11 Quiet city.** No failures and no actions => every node operational at every tick, zero events, `fullRestoreHours === 0`.
- **P12 Snapshot round-trip.** `restore(JSON.parse(JSON.stringify(snapshotAt(t))))` then running to the end equals the uninterrupted run. *(R6.2, R6.3)*

## Error handling
- Unknown ids in `createSim` scenario -> throw `Error('unknown node id: X')`; the controller pre-filters ids so users never see it.
- Actions on unknown nodes/crews -> `ActionReceipt{accepted:false}` and not logged.
- Never throw inside `step()` for data reasons; record `action_skipped` instead.

## Performance notes
Precompute per node: hard groups as index arrays, provider indices, backup indices. Use typed arrays internally if needed but expose plain JSON in `SimState`/frames.

## Implementation notes (Coder A, verified by tests)
- **P9 result.** With unlimited budget, appending a valid repair to the end of the plan held for 5000 fast-check runs (`FC_RUNS=5000`), so P9 stays as stated. Model caveat kept on record: a crew that *skips* an already-repaired target moves on earlier and may dispatch while a road is still dark (x2 travel) instead of after it is lit, so a Graham-style scheduling anomaly is possible in principle. fast-check found none; if one ever appears, shrink it into `tests/unit/regressions.test.ts` and restate P9 as "per-crew timelines are monotone".
- **R4.3 "repair on arrival".** A second crew arriving at a node that is still being repaired by another crew is allowed to start (it is still `damaged`); rule R4 flags such plans statically, and the extra repair only costs budget.
- **Crew position on a skipped arrival.** The crew has physically arrived, so `position = target` even when the action is skipped.
- **Immediate rejection (`applyAction`).** Unknown node/crew and repair skill mismatches are rejected and NOT logged; actions after the horizon are rejected with "simulation already finished". `evaluatePlan` reports them as `skipped` assignments (`departTick = arriveTick = planStartTick`, `doneTick = null`) and does not add R10 on top of R1/R2/R3.
- **R10** is a warning for (a) `action_skipped` at arrival (target undamaged, no budget, no fuel/generator) and (b) actions rejected for a reason not covered by R1-R3.
- **Cascade `cause`** is `anyOf[0]` of the first unsatisfied hard group (the contract's "smallest id among non-functional providers", since all providers of an unsatisfied group are non-functional and anyOf is sorted).
- **Generator guarantees** (so the hero demo works for every seed): the substation nearest the city centre ("hub") always feeds >= min(3, n) telecom towers, one pump whose tower is single-fed, two districts single-fed from that tower, and hospital hsp-01 with a single power feed and the shortest generator (6-8 h). `P8` checks this for every seed and size.
- **Layout** never emits `-0` (it broke the JSON snapshot round trip, see regressions).
- **Performance** (medium, 48 h, 193 frames): ~1.5 ms warm, ~8-11 ms cold; frames share interned `NodeFrame` constants for healthy nodes.
