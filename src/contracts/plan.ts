/**
 * CONTRACT - Recovery plans, verification verdicts, comparisons. FROZEN.
 */
import type { NodeId } from './city';
import type { CrewId } from './scenario';
import type { PlanAction, PlanActionKind, ScalarMetricKey, SimMetrics, TickFrame } from './sim';

/** Built-in planner strategies (also used as URL ids). */
export type PlanStrategyId =
  | 'baseline_no_action'
  | 'greedy_people'
  | 'hospital_first'
  | 'shortest_repair_first'
  | 'balanced_search'
  /** CC-1: deliberately unconstrained Planner draft that the Verifier must reject (never offered; not in PLAN_STRATEGIES). */
  | 'red_team_draft';
export const PLAN_STRATEGIES: readonly PlanStrategyId[] = [
  'baseline_no_action',
  'greedy_people',
  'hospital_first',
  'shortest_repair_first',
  'balanced_search',
] as const;
export const STRATEGY_LABELS: Readonly<Record<PlanStrategyId, string>> = {
  baseline_no_action: 'Do nothing (baseline)',
  greedy_people: 'Most people first',
  hospital_first: 'Hospitals first',
  shortest_repair_first: 'Quick wins first',
  balanced_search: 'Balanced (beam search)',
  red_team_draft: 'Unconstrained draft (red team)',
};

export interface Plan {
  /** Deterministic id: `${strategy}:${seed}:${hash of actions}`. */
  readonly id: string;
  readonly strategy: PlanStrategyId;
  readonly title: string;
  /** One-line human rationale written by the Planner. */
  readonly rationale: string;
  /**
   * Ordered actions. Each crew executes ITS actions in the order they appear here.
   * All actions are enqueued at scenario.planStartTick on a fresh simulation.
   */
  readonly actions: readonly PlanAction[];
  /** Metrics the Planner claims; the Verifier must reproduce them exactly (P5). */
  readonly claimed: SimMetrics | null;
}

/** Rules checked by the Verifier. Each has a stable id used in UI and tests. */
export type RuleId =
  | 'R1_KNOWN_NODES'
  | 'R2_KNOWN_CREWS'
  | 'R3_CREW_SKILL'
  | 'R4_NO_DUPLICATE_REPAIR'
  | 'R5_REPAIR_TARGET_DAMAGED'
  | 'R6_BUDGET'
  | 'R7_GENERATORS'
  | 'R8_FUEL'
  | 'R9_REFUEL_HAS_GENERATOR'
  | 'R10_NO_SKIPPED_ACTIONS'
  | 'R11_CLAIM_REPRODUCED'
  | 'R12_DETERMINISTIC_REPLAY';

export interface RuleSpec {
  readonly id: RuleId;
  readonly title: string;
  readonly severity: 'error' | 'warning';
}
export const RULES: Readonly<Record<RuleId, RuleSpec>> = {
  R1_KNOWN_NODES: { id: 'R1_KNOWN_NODES', title: 'Every action targets a node in this city', severity: 'error' },
  R2_KNOWN_CREWS: { id: 'R2_KNOWN_CREWS', title: 'Every action uses a crew in this scenario', severity: 'error' },
  R3_CREW_SKILL: { id: 'R3_CREW_SKILL', title: 'Repair crews have the required skill', severity: 'error' },
  R4_NO_DUPLICATE_REPAIR: { id: 'R4_NO_DUPLICATE_REPAIR', title: 'No node is repaired twice', severity: 'error' },
  R5_REPAIR_TARGET_DAMAGED: { id: 'R5_REPAIR_TARGET_DAMAGED', title: 'Repairs target damaged nodes', severity: 'error' },
  R6_BUDGET: { id: 'R6_BUDGET', title: 'Total repair cost within budget', severity: 'error' },
  R7_GENERATORS: { id: 'R7_GENERATORS', title: 'Mobile generators within stock', severity: 'error' },
  R8_FUEL: { id: 'R8_FUEL', title: 'Fuel deliveries within stock', severity: 'error' },
  R9_REFUEL_HAS_GENERATOR: { id: 'R9_REFUEL_HAS_GENERATOR', title: 'Refuels target nodes with a generator', severity: 'error' },
  R10_NO_SKIPPED_ACTIONS: { id: 'R10_NO_SKIPPED_ACTIONS', title: 'Every action executes in simulation', severity: 'warning' },
  R11_CLAIM_REPRODUCED: { id: 'R11_CLAIM_REPRODUCED', title: "Simulation reproduces the planner's claimed metrics", severity: 'error' },
  R12_DETERMINISTIC_REPLAY: { id: 'R12_DETERMINISTIC_REPLAY', title: 'Two independent replays are identical', severity: 'error' },
};

export interface RuleViolation {
  readonly rule: RuleId;
  readonly severity: 'error' | 'warning';
  /** Index into Plan.actions, or null for plan-level violations. */
  readonly actionIndex: number | null;
  readonly nodeId: NodeId | null;
  readonly message: string;
}

/** Per-action execution trace from simulation, for crew route drawing and Gantt bars. */
export interface CrewAssignment {
  readonly crewId: CrewId;
  readonly actionIndex: number;
  readonly kind: PlanActionKind;
  readonly nodeId: NodeId;
  readonly departTick: number;
  readonly arriveTick: number;
  /** Tick the action completed, or null if skipped / not finished within horizon. */
  readonly doneTick: number | null;
  readonly skipped: boolean;
}

/** Output of EngineAPI.evaluatePlan: a fresh, full-horizon simulation of the plan. Pure & deterministic. */
export interface PlanEvaluation {
  readonly planId: string;
  readonly metrics: SimMetrics;
  /** frames.length === horizonTicks + 1; frames[t].tick === t. */
  readonly frames: readonly TickFrame[];
  readonly assignments: readonly CrewAssignment[];
  /** Static + dynamic rule checks R1-R10 (R11/R12 are added by the Verifier). */
  readonly violations: readonly RuleViolation[];
}

export interface PlanVerdict {
  readonly planId: string;
  /** 'verified' iff there are no 'error' severity violations among all checked rules. */
  readonly status: 'verified' | 'rejected';
  readonly checkedRules: readonly RuleId[];
  readonly violations: readonly RuleViolation[];
  readonly simulated: SimMetrics;
  readonly claimed: SimMetrics | null;
  readonly claimMatches: boolean;
  /** Ticks simulated for this verdict (for the "verified over 192 ticks" badge). */
  readonly evaluatedTicks: number;
}

export interface MetricDelta {
  readonly key: ScalarMetricKey;
  readonly a: number;
  readonly b: number;
  /** b - a. */
  readonly delta: number;
  /** Which plan is better on this metric (all scalar metrics: lower is better). */
  readonly better: 'a' | 'b' | 'tie';
}

export interface PlanComparison {
  readonly a: string;
  readonly b: string;
  readonly deltas: readonly MetricDelta[];
  /** Per-tick peopleServed difference (b - a), same length as horizon frames. */
  readonly servedDelta: readonly number[];
  /** true when a is no worse on every scalar metric and strictly better on one. */
  readonly aDominates: boolean;
  readonly bDominates: boolean;
}
