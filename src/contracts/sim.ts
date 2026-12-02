/**
 * CONTRACT - Simulation state, actions, events, frames and metrics. FROZEN.
 *
 * TICK SEMANTICS (normative; engine MUST follow, tests assert it):
 *  Evaluating tick t (t = 0 .. horizonTicks):
 *   1. Apply user actions logged for tick t (inject_failure sets damaged=true; plan actions are
 *      enqueued on their crew). At t = 0, Scenario.initialFailures are applied first.
 *   2. Advance crews, in Scenario.crews order, only if t >= scenario.planStartTick. For each crew:
 *      a) ARRIVAL (current && t === arriveTick): validate against live state, else emit action_skipped
 *         and clear current: repair needs target damaged and budgetRemaining >= cost (cost is then
 *         charged, repair_started emitted); refuel needs a generator backup on target and a fuel unit
 *         (consumed); deploy_generator needs a mobile generator left (consumed).
 *      b) COMPLETION (current && t === doneTick): repair -> damaged=false + repair_completed;
 *         refuel -> every generator on target set to capacity + refueled; deploy_generator -> append
 *         BackupRuntime{generator, covers power, MOBILE_GENERATOR_HOURS, source 'mobile'} (or reset an
 *         existing mobile one) + generator_deployed. Crew becomes idle at the target position.
 *      c) DISPATCH (no current && queue non-empty): pop front, emit crew_dispatched.
 *         travel = max(1, ceil(dist(position, target) / CREW_SPEED_UNITS_PER_TICK)), multiplied by
 *         ROAD_DARK_TRAVEL_MULTIPLIER if the target had an unsatisfied road group in frame t-1.
 *         arriveTick = t + travel; doneTick = arriveTick + work, where work = node.repair.ticks |
 *         REFUEL_TICKS | DEPLOY_GENERATOR_TICKS.
 *      Crews start idle at CityGraph.depot.
 *   3. Evaluate statuses in CityGraph.nodes order (a topological order), so supply propagates
 *      within the same tick:
 *        damaged                                   -> 'failed'
 *        all HARD groups satisfied                 -> 'operational'
 *        every unsatisfied HARD group is covered by a backup with remaining > 0
 *                                                  -> 'on_backup'; each used backup drains TICK_HOURS
 *                                                     (clamped at 0; backup_exhausted when it hits 0)
 *        otherwise                                 -> 'down_dependency'
 *      A group is satisfied when ANY provider is functional (operational | on_backup) in THIS tick.
 *   4. Emit transition events (see SimEvent), update cascade depth, record metrics and a TickFrame.
 *  Backups never recharge except through refuel / deploy_generator (property P4).
 *  `damaged` never becomes false except via repair_completed (property P2).
 */
import type { BackupKind, NodeId, ResourceType, Vec2 } from './city';
import type { CrewId, Scenario } from './scenario';

export type NodeStatus = 'operational' | 'on_backup' | 'down_dependency' | 'failed';
export const FUNCTIONAL_STATUSES: readonly NodeStatus[] = ['operational', 'on_backup'] as const;
export function isFunctional(s: NodeStatus): boolean {
  return s === 'operational' || s === 'on_backup';
}

export interface BackupRuntime {
  readonly kind: BackupKind;
  readonly covers: Exclude<ResourceType, 'road'>;
  readonly capacityHours: number;
  /** 0 <= remainingHours <= capacityHours. */
  remainingHours: number;
  readonly source: 'built_in' | 'mobile';
}

export interface NodeRuntime {
  readonly id: NodeId;
  status: NodeStatus;
  /** Physically broken; only cleared by a completed repair. */
  damaged: boolean;
  backups: BackupRuntime[];
  /**
   * Cascade depth of the CURRENT outage: 0 for damaged nodes, (depth of cause)+1 for down_dependency,
   * null when functional. Cause = smallest NodeId among non-functional providers of the FIRST
   * unsatisfied hard group (group order as in CityNode.requires) - deterministic.
   */
  cascadeDepth: number | null;
  cause: NodeId | null;
}

/** Actions a plan (or user) can schedule. Each targets one node and is executed by one crew. */
export type PlanAction =
  | { readonly kind: 'repair'; readonly nodeId: NodeId; readonly crewId: CrewId }
  | { readonly kind: 'refuel'; readonly nodeId: NodeId; readonly crewId: CrewId }
  | { readonly kind: 'deploy_generator'; readonly nodeId: NodeId; readonly crewId: CrewId };
export type PlanActionKind = PlanAction['kind'];

/** Anything that mutates a simulation, logged with its tick for exact replay (P3). */
export type UserAction = { readonly kind: 'inject_failure'; readonly nodeId: NodeId } | PlanAction;
export interface LoggedAction {
  readonly tick: number;
  readonly action: UserAction;
}

export type CrewPhase = 'idle' | 'travel' | 'work';
export interface CrewRuntime {
  readonly id: CrewId;
  phase: CrewPhase;
  position: Vec2;
  /** Pending actions in execution order (front = next). */
  queue: PlanAction[];
  current: {
    readonly action: PlanAction;
    readonly from: Vec2;
    readonly to: Vec2;
    readonly departTick: number;
    readonly arriveTick: number;
    readonly doneTick: number;
  } | null;
}

export interface ResourceLedger {
  budgetRemaining: number;
  mobileGeneratorsRemaining: number;
  fuelUnitsRemaining: number;
}

/** Full JSON-serializable state. structuredClone / JSON round-trip MUST be lossless. */
export interface SimState {
  readonly scenario: Scenario;
  /** Last evaluated tick; -1 before the first step. */
  tick: number;
  readonly horizonTicks: number;
  nodes: Record<NodeId, NodeRuntime>;
  crews: Record<CrewId, CrewRuntime>;
  ledger: ResourceLedger;
  /** Every applied action with its tick, in application order. */
  log: LoggedAction[];
  /** Next SimEvent.seq. */
  eventSeq: number;
}

// ---------- Events ----------
interface EventBase {
  /** Global monotonically increasing sequence number within a simulation. */
  readonly seq: number;
  readonly tick: number;
  readonly nodeId: NodeId;
}
export type SimEvent =
  /** Node became damaged (initial failure or inject_failure). depth 0. */
  | (EventBase & { readonly kind: 'failure' })
  /** Any non-down_dependency status -> down_dependency (incl. failed -> repaired-but-unsupplied). `cause` = blamed provider; depth = cause depth + 1. */
  | (EventBase & { readonly kind: 'cascade_failure'; readonly cause: NodeId; readonly resource: ResourceType; readonly depth: number })
  /** Any status -> on_backup (may co-occur with 'restored' when coming from a non-functional status). */
  | (EventBase & { readonly kind: 'backup_started'; readonly backup: BackupKind; readonly remainingHours: number })
  /** A backup reached 0 hours this tick (node will be down_dependency next tick unless supply returns). */
  | (EventBase & { readonly kind: 'backup_exhausted'; readonly backup: BackupKind })
  /** Non-functional -> functional. */
  | (EventBase & { readonly kind: 'restored' })
  | (EventBase & { readonly kind: 'crew_dispatched'; readonly crewId: CrewId; readonly action: PlanActionKind; readonly arriveTick: number })
  | (EventBase & { readonly kind: 'repair_started'; readonly crewId: CrewId; readonly doneTick: number; readonly cost: number })
  | (EventBase & { readonly kind: 'repair_completed'; readonly crewId: CrewId })
  | (EventBase & { readonly kind: 'refueled'; readonly crewId: CrewId })
  | (EventBase & { readonly kind: 'generator_deployed'; readonly crewId: CrewId })
  /** Action could not be executed (e.g. repair target not damaged on arrival); crew moves on. */
  | (EventBase & { readonly kind: 'action_skipped'; readonly crewId: CrewId; readonly action: PlanActionKind; readonly reason: string });
export type SimEventKind = SimEvent['kind'];

// ---------- Frames (scrubber / scene input) ----------
export interface NodeFrame {
  readonly status: NodeStatus;
  /** Lowest remaining/capacity over backups currently in use, else null. 0..1 */
  readonly backupFraction: number | null;
  /** Repair progress 0..1 while a crew works on it, else null. */
  readonly repairProgress: number | null;
  readonly cascadeDepth: number | null;
}
export interface CrewFrame {
  readonly crewId: CrewId;
  readonly phase: CrewPhase;
  readonly targetNodeId: NodeId | null;
  readonly from: Vec2;
  readonly to: Vec2;
  /** 0..1 along travel (phase 'travel') or work (phase 'work'); 0 when idle. */
  readonly progress: number;
}
/** Immutable per-tick snapshot for display. frames[t] describes the state AFTER evaluating tick t. */
export interface TickFrame {
  readonly tick: number;
  readonly nodes: Readonly<Record<NodeId, NodeFrame>>;
  readonly crews: readonly CrewFrame[];
  readonly peopleServed: number;
  /** Events emitted while evaluating this tick, ordered by seq. */
  readonly events: readonly SimEvent[];
}

// ---------- Metrics ----------
/**
 * Definitions (normative):
 *  peopleServedOverTime[t] = sum(population of districts functional at frame t), length = horizonTicks + 1
 *  personHoursLost         = sum_t (totalPopulation - peopleServedOverTime[t]) * TICK_HOURS
 *  hospitalIcuHoursLost    = sum_t sum_{hospital not functional at t} icuBeds * TICK_HOURS
 *  outageHours             = sum_t count(nodes with status failed|down_dependency at t) * TICK_HOURS
 *  cascadeDepth            = max depth over all cascade_failure events (0 if only direct failures, 0 if none)
 *  nodesDownPeak           = max_t count(nodes failed|down_dependency at t)
 *  backupsExhausted        = number of backup_exhausted events
 *  fullRestoreHours        = smallest t such that every node is functional in all frames t..horizon, times
 *                            TICK_HOURS; null if the final frame has a non-functional node (0 if never disrupted)
 *  costSpent               = sum of repair_started costs
 */
export interface SimMetrics {
  readonly totalPopulation: number;
  readonly peopleServedOverTime: readonly number[];
  readonly personHoursLost: number;
  readonly hospitalIcuHoursLost: number;
  readonly outageHours: number;
  readonly cascadeDepth: number;
  readonly nodesDownPeak: number;
  readonly backupsExhausted: number;
  readonly fullRestoreHours: number | null;
  readonly costSpent: number;
}

/** Scalar metrics used for comparisons, badges and claim checks. Lower is better unless noted. */
export type ScalarMetricKey =
  | 'personHoursLost'
  | 'hospitalIcuHoursLost'
  | 'outageHours'
  | 'cascadeDepth'
  | 'nodesDownPeak'
  | 'backupsExhausted'
  | 'costSpent';
export const SCALAR_METRIC_KEYS: readonly ScalarMetricKey[] = [
  'personHoursLost',
  'hospitalIcuHoursLost',
  'outageHours',
  'cascadeDepth',
  'nodesDownPeak',
  'backupsExhausted',
  'costSpent',
] as const;
export const METRIC_LABELS: Readonly<Record<ScalarMetricKey, { label: string; unit: string }>> = {
  personHoursLost: { label: 'Person-hours without service', unit: 'person-h' },
  hospitalIcuHoursLost: { label: 'ICU bed-hours lost', unit: 'bed-h' },
  outageHours: { label: 'Facility outage-hours', unit: 'node-h' },
  cascadeDepth: { label: 'Cascade depth', unit: 'hops' },
  nodesDownPeak: { label: 'Peak facilities down', unit: 'nodes' },
  backupsExhausted: { label: 'Backups exhausted', unit: 'count' },
  costSpent: { label: 'Repair cost', unit: 'units' },
};

export const METRIC_EPSILON = 1e-9;
/** Exact-within-epsilon equality of two metric sets (arrays compared element-wise). Used by P5. */
export function metricsEqual(a: SimMetrics, b: SimMetrics): boolean {
  const near = (x: number, y: number) => Math.abs(x - y) <= METRIC_EPSILON * Math.max(1, Math.abs(x), Math.abs(y));
  if (a.totalPopulation !== b.totalPopulation) return false;
  if (a.fullRestoreHours !== b.fullRestoreHours) {
    if (a.fullRestoreHours === null || b.fullRestoreHours === null || !near(a.fullRestoreHours, b.fullRestoreHours)) return false;
  }
  for (const k of SCALAR_METRIC_KEYS) if (!near(a[k], b[k])) return false;
  if (a.peopleServedOverTime.length !== b.peopleServedOverTime.length) return false;
  return a.peopleServedOverTime.every((v, i) => near(v, b.peopleServedOverTime[i]!));
}

/** Result of one engine step. */
export interface TickResult {
  readonly frame: TickFrame;
  readonly done: boolean;
}

/** Opaque-ish deep copy of a SimState for scrubbing/restore. */
export interface SimSnapshot {
  readonly tick: number;
  readonly state: SimState;
}
