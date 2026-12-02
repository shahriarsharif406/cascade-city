# Requirements: Agent Council (Analyst, Planner, Verifier, Reviewer)

Feature owner: Coder A. Contract: `src/contracts/agents.ts`, `src/contracts/plan.ts`.
The agents are deterministic TypeScript modules. No LLM is required; the README says so plainly.

## R1 Analyst
1. WHEN a deliberation starts THE SYSTEM SHALL emit exactly one `analysis` message containing damaged, down-by-dependency and on-backup node lists for the given frame, plus baseline metrics.
2. THE SYSTEM SHALL rank at most 8 critical nodes by downstream people at risk (desc), then node id (asc), and include hours of backup left where applicable.
3. THE SYSTEM SHALL phrase 2-4 findings in plain language without predicting real-world events.

## R2 Planner
1. WHEN the Analyst reports THE SYSTEM SHALL propose one plan per requested strategy (`PLAN_STRATEGIES` by default, baseline included as the "do nothing" reference).
2. THE SYSTEM SHALL only assign repairs to crews with a matching skill and SHALL respect budget, generator and fuel stock when constructing plans.
3. WHEN proposing `balanced_search` THE SYSTEM SHALL run a beam search (width <= 6, depth = number of damaged nodes, <= 120 plan evaluations) seeded with the other strategies' plans, minimising the weighted objective `personHoursLost + 40 * hospitalIcuHoursLost + 5 * outageHours`.
4. THE SYSTEM SHALL attach `claimed` metrics to every proposal, taken from its own `evaluatePlan` call.
5. THE SYSTEM SHALL give each plan a deterministic id and a one-line rationale.

## R3 Verifier
1. WHEN a plan is proposed THE SYSTEM SHALL re-simulate it from scratch twice (independent `evaluatePlan` calls) and check rules R1-R12.
2. IF any error-severity rule is violated THEN THE SYSTEM SHALL mark the plan `rejected` and SHALL NOT offer it as an option in the UI.
3. THE SYSTEM SHALL emit one `verification` message per proposal listing checked rules, violations and simulated metrics.

## R4 Reviewer
1. WHEN all verdicts are in THE SYSTEM SHALL rank verified plans by the Planner objective (ties by plan id) and compute the Pareto front over `SCALAR_METRIC_KEYS`.
2. THE SYSTEM SHALL recommend a plan on the Pareto front and explain at least one trade-off against the runner-up in plain numbers.
3. THE SYSTEM SHALL NOT recommend `baseline_no_action` when any verified plan dominates it.

## R5 Orchestration and determinism
1. THE SYSTEM SHALL expose `deliberate(input)` as a synchronous generator yielding messages in protocol order and returning a `CouncilOutcome`.
2. WHEN `deliberate` runs twice on equal inputs THE SYSTEM SHALL yield identical messages (ids, ts, payloads).
3. THE SYSTEM SHALL complete a medium-city deliberation in under 1.5 s.

## R6 Optional narration
1. WHERE a user supplies their own LLM key in the settings drawer THE SYSTEM SHALL allow optional `narration` messages that only rephrase existing messages; narration SHALL NOT change plans, verdicts or rankings.
2. THE SYSTEM SHALL default to `nullNarration` and make no network requests.
