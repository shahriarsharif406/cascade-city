# Requirements: Cascade Engine

Feature owner: Coder A. Contract: `src/contracts/{city,time,scenario,sim,plan,engine-api,rng}.ts`.
Notation: EARS. "The engine" = `createEngine()` from `src/engine/index.ts`.

## R1 Synthetic city generation
**User story:** As a learner, I want a believable but generic city so that what I learn is about systems, not one real place.

1. WHEN `generateCity(seed, size)` is called THE SYSTEM SHALL return a city whose node counts equal `CITY_SIZE_SPEC[size].counts` exactly.
2. WHEN `generateCity` is called twice with the same `(seed, size)` THE SYSTEM SHALL return deep-equal graphs.
3. THE SYSTEM SHALL order `city.nodes` by `(KIND_META.rank, id)` and every dependency edge SHALL point from a lower-rank provider to a higher-rank consumer.
4. THE SYSTEM SHALL give every district a hard `power` group and a hard `water` group, every hospital a `power` group with a generator backup and a `water` group with a reservoir backup, and every telecom tower a `power` group with a battery backup.
5. WHERE a consumer has two or more providers of a resource within reach THE SYSTEM SHALL put at least two providers into the OR-group for at least 40% of districts (redundancy makes plans interesting).
6. WHEN `validateCity(city)` is called on a generated city THE SYSTEM SHALL return no issues.
7. THE SYSTEM SHALL keep all positions inside `[-extent, extent]` and node footprints non-overlapping.
8. THE SYSTEM SHALL produce terrain (`water`, `parks`, `roads`) from a derived seed so the scene is deterministic too.

## R2 Dependency evaluation
1. WHEN a tick is evaluated THE SYSTEM SHALL evaluate nodes in `city.nodes` order so supply propagates within the same tick.
2. WHEN a node is damaged THE SYSTEM SHALL set its status to `failed`.
3. WHEN every hard requirement group of an undamaged node has at least one functional provider THE SYSTEM SHALL set its status to `operational`.
4. IF an undamaged node has an unsatisfied hard group that no backup with remaining hours covers THEN THE SYSTEM SHALL set its status to `down_dependency` and record a deterministic `cause` and `cascadeDepth`.
5. WHILE a `road` group is unsatisfied THE SYSTEM SHALL NOT change the node's status (soft resource) and SHALL multiply crew travel time to it by `ROAD_DARK_TRAVEL_MULTIPLIER`.

## R3 Backups
1. IF every unsatisfied hard group of an undamaged node is covered by a backup with remaining hours > 0 THEN THE SYSTEM SHALL set status `on_backup` and drain each used backup by `TICK_HOURS`.
2. WHEN a backup reaches 0 hours THE SYSTEM SHALL emit `backup_exhausted` exactly once for that depletion.
3. THE SYSTEM SHALL NOT increase any backup's remaining hours except through `refuel` or `deploy_generator` completion.

## R4 Crews and repairs
1. WHEN a plan is applied THE SYSTEM SHALL enqueue each action on its crew in plan order and SHALL NOT dispatch any crew before `scenario.planStartTick`.
2. WHEN a crew is idle and has queued actions THE SYSTEM SHALL dispatch it with travel ticks computed as specified in `sim.ts`.
3. WHEN a crew arrives THE SYSTEM SHALL validate the action against live state and either start work (charging cost) or emit `action_skipped` with a reason.
4. WHEN repair work completes THE SYSTEM SHALL clear `damaged` and emit `repair_completed`; no other path SHALL clear `damaged`.

## R5 Metrics
1. THE SYSTEM SHALL compute `SimMetrics` exactly as defined in the `sim.ts` doc comment.
2. THE SYSTEM SHALL record one `TickFrame` per evaluated tick with `frames[t].tick === t`.

## R6 Determinism, snapshots, replay
1. WHEN the same city, scenario and action log are simulated THE SYSTEM SHALL produce identical frames, events and metrics.
2. WHEN `restore(snapshotAt(t))` is followed by the same subsequent actions THE SYSTEM SHALL reproduce the original continuation.
3. THE SYSTEM SHALL keep `SimState` JSON-serializable (no Maps, Sets, classes, functions, `undefined` values or NaN).
4. THE SYSTEM SHALL NOT call `Math.random`, `Date.now` or `performance.now` in engine or agent code.

## R7 Shareable scenarios
1. WHEN a scenario is encoded with `encodeLinkState` and decoded with `decodeLinkState` THE SYSTEM SHALL return the normalized scenario unchanged.
2. IF a link references a node id that does not exist in the generated city THEN THE SYSTEM SHALL drop it and surface a warning toast (controller), never crash.

## R8 Plan evaluation and comparison
1. WHEN `evaluatePlan` is called THE SYSTEM SHALL simulate a fresh run to the horizon and return metrics, frames, crew assignments and rule violations R1-R10.
2. WHEN `comparePlans(a, b)` is called THE SYSTEM SHALL return per-metric deltas, per-tick served deltas and dominance flags.

## R9 Performance
1. WHEN a `medium` city is evaluated over 48 h (193 frames) THE SYSTEM SHALL finish in under 15 ms on a 2020-class laptop (so the planner can afford ~100 evaluations).
