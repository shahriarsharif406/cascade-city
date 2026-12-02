/**
 * CONTRACT - Agent council message protocol. FROZEN.
 *
 * The agents are DETERMINISTIC TypeScript modules (no LLM, no network). They talk through typed
 * messages that the UI renders in the agent log. Same inputs => identical message sequence.
 * Flow per deliberation:
 *   system -> analyst      : request (kickoff)
 *   analyst -> all         : analysis
 *   planner -> verifier    : plan_proposal (one per strategy, baseline included)
 *   verifier -> all        : verification (one per proposal; rejected plans are NEVER shown as options)
 *   reviewer -> all        : review (ranking of VERIFIED plans + recommendation)
 *   any -> all             : note (short debate lines, e.g. "Planner: hospital_first trades 4k person-h for 36 ICU bed-h")
 */
import type { NodeId, NodeKind } from './city';
import type { CityGraph } from './city';
import type { Plan, PlanStrategyId, PlanVerdict, PlanComparison } from './plan';
import type { Scenario } from './scenario';
import type { SimMetrics, TickFrame } from './sim';

export type AgentId = 'analyst' | 'planner' | 'verifier' | 'reviewer' | 'system' | 'user';
export type AgentRecipient = AgentId | 'all';

export const AGENT_PROFILES: Readonly<Record<Exclude<AgentId, 'system' | 'user'>, { name: string; role: string }>> = {
  analyst: { name: 'Analyst', role: 'Reads the cascade: what failed, why, what runs on borrowed time.' },
  planner: { name: 'Planner', role: 'Searches crew schedules and proposes recovery plans with claimed outcomes.' },
  verifier: { name: 'Verifier', role: 'Re-simulates every plan from scratch and checks it against the rules.' },
  reviewer: { name: 'Reviewer', role: 'Compares verified plans, surfaces trade-offs, recommends one.' },
};

export interface CriticalNode {
  readonly nodeId: NodeId;
  readonly kind: NodeKind;
  /** People (district population downstream) depending on this node. */
  readonly peopleAtRisk: number;
  /** Hours until a backup runs out, if on backup. */
  readonly hoursOfBackupLeft: number | null;
  readonly reason: string;
}

export interface AnalysisReport {
  readonly tick: number;
  readonly damaged: readonly NodeId[];
  readonly downByDependency: readonly NodeId[];
  readonly onBackup: readonly NodeId[];
  /** Sorted by peopleAtRisk desc, then nodeId asc. At most 8. */
  readonly critical: readonly CriticalNode[];
  /** Baseline (no action) metrics for the scenario. */
  readonly baseline: SimMetrics;
  /** 2-4 short plain-language findings. */
  readonly findings: readonly string[];
}

export interface ReviewReport {
  /** Verified plan ids, best first (lexicographic over Reviewer's weighted score, ties by plan id). */
  readonly ranking: readonly string[];
  readonly recommendedPlanId: string | null;
  /** Plan ids not dominated by any other verified plan on all scalar metrics. */
  readonly paretoFront: readonly string[];
  readonly comparisons: readonly PlanComparison[];
  readonly rationale: readonly string[];
}

export type AgentPayload =
  | { readonly kind: 'request'; readonly text: string }
  | { readonly kind: 'analysis'; readonly report: AnalysisReport }
  | { readonly kind: 'plan_proposal'; readonly plan: Plan }
  | { readonly kind: 'verification'; readonly verdict: PlanVerdict }
  | { readonly kind: 'review'; readonly report: ReviewReport }
  | { readonly kind: 'note'; readonly text: string; readonly refs: readonly NodeId[] }
  /** Optional LLM narration (off by default). Never affects decisions. */
  | { readonly kind: 'narration'; readonly text: string; readonly provider: string };
export type AgentMessageKind = AgentPayload['kind'];

export interface AgentMessage<P extends AgentPayload = AgentPayload> {
  /** `${seq}` within a deliberation, zero-padded to 4 digits: "0000", "0001"... */
  readonly id: string;
  readonly from: AgentId;
  readonly to: AgentRecipient;
  readonly kind: P['kind'];
  readonly payload: P;
  /** Deterministic logical timestamp = sequence index. NEVER Date.now(). UI paces display itself. */
  readonly ts: number;
  /** Sim tick the deliberation is about. */
  readonly tick: number;
}

export interface DeliberationInput {
  readonly city: CityGraph;
  readonly scenario: Scenario;
  /** Frame the user is looking at when they ask the council (usually the live tick). */
  readonly frame: TickFrame;
  /** Strategies to run; default = all PLAN_STRATEGIES. */
  readonly strategies?: readonly PlanStrategyId[];
}

export interface CouncilOutcome {
  readonly messages: readonly AgentMessage[];
  readonly analysis: AnalysisReport;
  /** Only verified plans, in Reviewer ranking order. */
  readonly verifiedPlans: readonly Plan[];
  readonly verdicts: Readonly<Record<string, PlanVerdict>>;
  readonly rejectedPlanIds: readonly string[];
  readonly review: ReviewReport;
}

export interface AgentCouncilAPI {
  /**
   * Run a full deliberation. Synchronous generator: yields each message as produced and returns the
   * outcome. Must complete in < 1.5 s for a 'medium' city on a laptop. Deterministic.
   */
  deliberate(input: DeliberationInput): Generator<AgentMessage, CouncilOutcome, void>;
}

/** Optional bring-your-own-key narration. Default implementation returns null (no network). */
export interface NarrationProvider {
  readonly id: string;
  readonly enabled: boolean;
  narrate(message: AgentMessage): Promise<string | null>;
}
