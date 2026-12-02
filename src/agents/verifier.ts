/** Verifier (spec: agent-planner R3): re-simulates a plan twice from scratch and checks rules R1-R12. */
import {
  RULES,
  SCALAR_METRIC_KEYS,
  METRIC_EPSILON,
  metricsEqual,
  type CityGraph,
  type EngineAPI,
  type Plan,
  type PlanVerdict,
  type RuleId,
  type RuleViolation,
  type Scenario,
} from '../contracts';

export const CHECKED_RULES: readonly RuleId[] = Object.keys(RULES) as RuleId[];

export function verify(engine: EngineAPI, city: CityGraph, scenario: Scenario, plan: Plan): PlanVerdict {
  const first = engine.evaluatePlan(city, scenario, plan);
  const second = engine.evaluatePlan(city, scenario, plan);
  const violations: RuleViolation[] = [...first.violations];
  const claimed = plan.claimed;
  let claimMatches = false;
  if (claimed === null) {
    violations.push({ rule: 'R11_CLAIM_REPRODUCED', severity: RULES.R11_CLAIM_REPRODUCED.severity, actionIndex: null, nodeId: null, message: 'plan carries no claimed metrics' });
  } else if (metricsEqual(claimed, first.metrics)) {
    claimMatches = true;
  } else {
    const key = SCALAR_METRIC_KEYS.find((k) => Math.abs(claimed[k] - first.metrics[k]) > METRIC_EPSILON * Math.max(1, Math.abs(claimed[k]))) ?? null;
    const detail = key !== null ? `${key}: claimed ${claimed[key]}, simulated ${first.metrics[key]}` : 'served-over-time series differs';
    violations.push({ rule: 'R11_CLAIM_REPRODUCED', severity: RULES.R11_CLAIM_REPRODUCED.severity, actionIndex: null, nodeId: null, message: `claim not reproduced (${detail})` });
  }
  if (JSON.stringify(first) !== JSON.stringify(second)) {
    violations.push({ rule: 'R12_DETERMINISTIC_REPLAY', severity: RULES.R12_DETERMINISTIC_REPLAY.severity, actionIndex: null, nodeId: null, message: 'two independent replays differ' });
  }
  return {
    planId: plan.id,
    status: violations.some((v) => v.severity === 'error') ? 'rejected' : 'verified',
    checkedRules: CHECKED_RULES,
    violations,
    simulated: first.metrics,
    claimed,
    claimMatches,
    evaluatedTicks: first.frames.length,
  };
}
