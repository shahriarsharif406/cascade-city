# Design: Agent Council

## Overview
Four deterministic roles exchange typed `AgentMessage`s. The differentiator: **no plan reaches the user unverified**. The Verifier re-runs the engine from scratch and checks a published rule list; the UI shows the verdict badge with the rule count and ticks simulated.

```
system --request--> analyst --analysis--> planner --plan_proposal x N--> verifier
verifier --verification x N--> reviewer --review--> all (UI: ranking, recommendation, compare)
```

## Modules (`src/agents/`, owner Coder A)
| Module | Responsibility |
|---|---|
| `analyst.ts` | `analyze(engine, input): AnalysisReport` |
| `planner.ts` | strategy functions `(ctx) => PlanAction[]`, `balancedSearch`, `buildPlan(strategy)` with claimed metrics |
| `verifier.ts` | `verify(engine, city, scenario, plan): PlanVerdict` (R1-R12) |
| `reviewer.ts` | ranking, Pareto front, trade-off sentences |
| `council.ts` | `createCouncil(engine)` generator orchestration, message ids/ts |
| `narration.ts` | `NarrationProvider` interface impls: `nullNarration` (default), optional BYO-key stub |

## Strategies
- `baseline_no_action`: empty action list (reference line in charts).
- `greedy_people`: repeatedly pick the damaged node with max downstream population; assign to the skill-matching crew with the earliest finish time.
- `hospital_first`: nodes upstream of hospitals first (by ICU beds), then greedy_people; deploy mobile generators at hospitals whose generator runs out before the planned repair.
- `shortest_repair_first`: ascending `repair.ticks`, ties by downstream population.
- `balanced_search`: beam search over the next action to append (node, crew) pairs, scored by the full simulated objective; seeded with the three heuristic plans.

Crew assignment helper (shared): earliest-finish crew among skill-capable crews, simulated travel included; ties by crew order.

## Verification rules
Defined in `RULES` (`plan.ts`). R1-R9 static/dynamic checks come from `evaluatePlan`; the Verifier adds R11 (claims reproduced: `metricsEqual`) and R12 (two evaluations deep-equal).

## Correctness properties (tests in `tests/property/`)
- **P5 Verified => reproducible.** Every verified plan satisfies `metricsEqual(plan.claimed, evaluatePlan(plan).metrics)`.
- **P13 Only verified plans surface.** `outcome.verifiedPlans` all have verdict `verified`; `rejectedPlanIds` never appear in `review.ranking`.
- **P14 Verifier is not a rubber stamp.** For a random verified plan: perturbing any claimed scalar metric, adding an unknown node, giving a repair to a wrong-skill crew, or exceeding the budget each yields `rejected` with the matching rule id.
- **P15 Council determinism.** Two `deliberate` runs on equal input yield deep-equal message arrays.
- **P16 Reviewer soundness.** `recommendedPlanId` is in `paretoFront` and is verified; baseline is never recommended when dominated.
- **P17 Search is no worse than its seeds.** The `balanced_search` objective is <= every heuristic strategy's objective for the same input.

## UI contract notes
The controller paces messages (e.g. 350 ms apart; instant with reduced motion). `note` messages carry `refs` so the scene can `highlightNodes(refs)` while the line is shown.

## Implementation notes (Coder A, verified by tests)
- **Search budget.** `createPlanner` caches evaluations by action list; `MAX_SEARCH_EVALUATIONS = 120` is a hard cap on cache misses across a deliberation's Planner phase, beam width 4, initial beam = the three heuristic plans + the empty plan. Candidates per state: up to 4 repairs (earliest-finish crew), up to 3 mobile-generator deployments on the districts/hospitals with the most down-time, refuels only when no generators remain. P17 holds structurally because the three heuristic plans are evaluated first and the best plan seen is returned.
- **Hospitals first** deploys mobile generators only where the repair-only plan lets a hospital generator run dry (`backup_exhausted` with `generator`), most ICU beds first, on the earliest-finish crew after the repairs.
- **No organic rejections.** Because the Planner respects skills, budget and stock (R2.2), an honest engine never produces a rejected plan. P13 therefore also runs against a fault-injecting engine (flaky replay -> R12, wrong claim -> R11) so rejection handling is exercised. If the demo needs a visible "rejected" beat, see CONTRACT_CHANGES.md CC-1.
- **Reviewer.** Ranking = lexicographic (objective, plan id). Recommended = best-ranked plan that is on the Pareto front (a lower-ranked-by-id tie could otherwise be dominated). The trade-off sentence compares against the best-ranked non-baseline plan whose metrics differ, in the form "<pick> saves A <unit>, B <unit> but gives up C <unit> compared with <alt>", plus an extra line when another plan protects ICU better.
- **Analyst** replays the baseline with `createSim` to the displayed tick to get exact backup hours and blamed causes; statuses come from the frame it was given.
- **Hero numbers** (substation_out, default seed, medium): see `tests/unit/scenarios.test.ts` (baseline 739,625 person-h; best verified plan 97,675; Hospitals first 111,725 with 0 ICU bed-h vs the pick's 27.5).
