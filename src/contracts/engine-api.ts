/**
 * CONTRACT - Engine API (implemented by Coder A in src/engine/). FROZEN.
 * Everything here is pure TypeScript with no DOM, no Three.js, no Date/Math.random.
 * Randomness comes only from createRng(seed) (see rng.ts).
 */
import type { CityGraph, CitySize, CityValidationIssue, NodeId } from './city';
import type { Plan, PlanComparison, PlanEvaluation } from './plan';
import type { Scenario } from './scenario';
import type { LoggedAction, PlanAction, SimMetrics, SimSnapshot, SimState, TickFrame, TickResult, UserAction } from './sim';

export interface ActionReceipt {
  readonly accepted: boolean;
  /** Reason when rejected immediately (unknown node/crew, skill mismatch...). */
  readonly reason: string | null;
}

/** A live, stateful simulation. Frames are recorded for every evaluated tick. */
export interface Simulation {
  readonly city: CityGraph;
  readonly scenario: Scenario;
  /** Read-only view of current state (do not mutate; use snapshot() for a copy). */
  getState(): Readonly<SimState>;
  /** Evaluate the next tick (first call evaluates tick 0). No-op returning done=true at horizon. */
  step(): TickResult;
  /** Step until state.tick === untilTick (clamped to horizon). Returns frames produced. */
  run(untilTick: number): readonly TickFrame[];
  /** Step to the horizon. */
  runToEnd(): readonly TickFrame[];
  /** Log an action for the NEXT evaluated tick (state.tick + 1). */
  applyAction(action: UserAction): ActionReceipt;
  /** Enqueue all plan actions (logged at the next tick, i.e. state.tick + 1). */
  applyPlan(actions: readonly PlanAction[]): readonly ActionReceipt[];
  /** Frames recorded so far; frames[t].tick === t. */
  getFrames(): readonly TickFrame[];
  /** Metrics over the frames recorded so far (final when tick === horizon). */
  getMetrics(): SimMetrics;
  /** Deep, JSON-safe copy of the current state. */
  snapshot(): SimSnapshot;
  /** Snapshot taken at the end of an already-evaluated tick (for the replay scrubber). */
  snapshotAt(tick: number): SimSnapshot;
  /** Restore state; frames/events after snapshot.tick are discarded. */
  restore(snapshot: SimSnapshot): void;
  /** Full action log (for replay / sharing). */
  getLog(): readonly LoggedAction[];
}

export interface EngineAPI {
  /** Deterministic: same (seed, size) => deep-equal CityGraph. Must pass validateCity with no issues. */
  generateCity(seed: number, size: CitySize): CityGraph;
  validateCity(city: CityGraph): readonly CityValidationIssue[];
  /** Ids in scenario.initialFailures that are unknown in the city are rejected with an Error. */
  createSim(city: CityGraph, scenario: Scenario): Simulation;
  /**
   * Fresh simulation: run with no actions until planStartTick - 1, enqueue plan.actions at
   * planStartTick, run to horizon. Pure; does not touch any live Simulation.
   */
  evaluatePlan(city: CityGraph, scenario: Scenario, plan: Plan): PlanEvaluation;
  /** Baseline (no actions) full-horizon run. Equivalent to evaluating an empty plan. */
  evaluateBaseline(city: CityGraph, scenario: Scenario): PlanEvaluation;
  comparePlans(a: PlanEvaluation, b: PlanEvaluation): PlanComparison;
  /** All nodes that transitively depend on `nodeId` via HARD edges, including itself, sorted by id. */
  downstreamOf(city: CityGraph, nodeId: NodeId): readonly NodeId[];
  /** Length (edges) of the longest hard-dependency path in the city. P7 bound. */
  longestDependencyPath(city: CityGraph): number;
}
