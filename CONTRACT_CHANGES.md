# Contract change requests

`src/contracts/**` is frozen. Do not edit it directly. Add an entry here; the architect (or the user) applies approved changes and updates the specs. The `contracts-drift-check` Kiro hook flags unlogged edits.

## Template
```
### CC-<n>: <short title>
- Requested by: Coder A | Coder B
- Date:
- File/type: src/contracts/<file>.ts -> <Type/field>
- Change: <exact proposed TypeScript>
- Why: <what cannot be done without it>
- Affected: requirements / properties / tasks / call sites
- Status: proposed | approved | applied | rejected
```

## Log


### CC-1: optional demo "red-team" draft so the storyboard's rejected-plan beat can happen
- Requested by: Coder A
- Date: 2026-12-03
- File/type: src/contracts/plan.ts -> PlanStrategyId / PLAN_STRATEGIES (no change needed for the engine)
- Change: none required for correctness. The Planner respects skills, budget and stock (agent-planner R2.2), so an honest run never yields a `rejected` verdict; the HANDOFF storyboard beat "one rejected, shown with rule id" cannot occur organically. Option A (no contract change): Coder B's controller shows the rejected badge only when `outcome.rejectedPlanIds` is non-empty and the demo video uses a fault-injected run (see tests/property/p13-*). Option B (contract change): add `'red_team_draft'` to `PlanStrategyId` and have the Planner submit an intentionally over-budget draft that the Verifier rejects with R6.
- Why: honesty of the demo vs. a visible rejection moment.
- Affected: agent-planner R2.1/R3.2, UI plans panel.
- Status: **applied** (2026-12-03, Opus reviewer): `'red_team_draft'` added to the `PlanStrategyId` union and `STRATEGY_LABELS` ('Unconstrained draft (red team)'); deliberately NOT added to `PLAN_STRATEGIES` (the council appends it explicitly, and it can never be a verified/linkable plan). The `as PlanStrategyId` cast in planner.ts and the `as never` cast in tests/unit/scenarios.test.ts were removed. History: Option B chosen by coordinator, first implemented with a local adapter: `RED_TEAM_STRATEGY = 'red_team_draft' as PlanStrategyId` in src/agents/planner.ts (no contract edit). Architect: add `'red_team_draft'` to `PlanStrategyId` (and a label) to remove the cast; `STRATEGY_LABELS['red_team_draft']` is currently undefined, so the UI should use `plan.title` ("Unconstrained draft (red team)").

### CC-2: informational - semantics Coder A chose where the contract was silent
- Requested by: Coder A
- Date: 2026-12-03
- File/type: sim.ts / plan.ts (documentation only)
- Change: none. `CrewAssignment` for actions rejected before simulation uses `skipped: true`, `departTick = arriveTick = planStartTick`, `doneTick = null`; actions never dispatched within the horizon get no assignment. `Simulation.snapshotAt(t)` throws for an unevaluated tick. `createSim` keeps one snapshot per tick; `evaluatePlan` does not.
- Why: the UI should not draw routes for `skipped` assignments.
- Status: informational.
