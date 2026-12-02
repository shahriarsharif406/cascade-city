/** Reviewer (spec: agent-planner R4): ranks verified plans, computes the Pareto front, explains trade-offs. */
import {
  METRIC_EPSILON,
  METRIC_LABELS,
  SCALAR_METRIC_KEYS,
  type EngineAPI,
  type Plan,
  type PlanComparison,
  type PlanEvaluation,
  type PlanVerdict,
  type ReviewReport,
  type ScalarMetricKey,
  type SimMetrics,
} from '../contracts';
import { fmt, objective } from './common';

export interface VerifiedEntry {
  readonly plan: Plan;
  readonly verdict: PlanVerdict;
}

const near = (x: number, y: number): boolean => Math.abs(x - y) <= METRIC_EPSILON * Math.max(1, Math.abs(x), Math.abs(y));

/** q dominates p: no worse on every scalar metric and strictly better on at least one. */
export function dominates(q: SimMetrics, p: SimMetrics): boolean {
  let strictly = false;
  for (const k of SCALAR_METRIC_KEYS) {
    if (!near(q[k], p[k])) {
      if (q[k] > p[k]) return false;
      strictly = true;
    }
  }
  return strictly;
}

/** comparePlans only needs ids and metrics, so verified metrics are wrapped into a thin evaluation. */
const thin = (e: VerifiedEntry): PlanEvaluation => ({ planId: e.plan.id, metrics: e.verdict.simulated, frames: [], assignments: [], violations: [] });

const KEYS_FOR_TRADEOFF: readonly ScalarMetricKey[] = ['personHoursLost', 'hospitalIcuHoursLost', 'outageHours', 'backupsExhausted', 'costSpent'];

function tradeoffSentence(pick: VerifiedEntry, alt: VerifiedEntry): string {
  const wins: string[] = [];
  const losses: string[] = [];
  for (const k of KEYS_FOR_TRADEOFF) {
    const d = alt.verdict.simulated[k] - pick.verdict.simulated[k];
    if (near(d, 0)) continue;
    const u = METRIC_LABELS[k].unit;
    (d > 0 ? wins : losses).push(`${fmt(Math.abs(d))} ${u}${k === 'costSpent' ? ' of repair cost' : ''}`);
  }
  if (wins.length === 0 && losses.length === 0) return `${alt.plan.title} reaches the same outcomes as ${pick.plan.title}; the difference is only crew ordering.`;
  const a = wins.length ? `${pick.plan.title} saves ${wins.join(', ')}` : `${pick.plan.title} saves nothing extra`;
  const b = losses.length ? ` but gives up ${losses.join(', ')} compared with ${alt.plan.title}` : ` compared with ${alt.plan.title}`;
  return a + b + '.';
}

export function review(engine: EngineAPI, entries: readonly VerifiedEntry[], rejected: readonly PlanVerdict[]): ReviewReport {
  const ranked = [...entries].sort((a, b) => objective(a.verdict.simulated) - objective(b.verdict.simulated) || (a.plan.id < b.plan.id ? -1 : 1));
  const paretoFront = ranked.filter((p) => !ranked.some((q) => q !== p && dominates(q.verdict.simulated, p.verdict.simulated))).map((e) => e.plan.id);
  const pick = ranked.find((e) => paretoFront.includes(e.plan.id)) ?? null;
  const comparisons: PlanComparison[] = pick ? ranked.filter((e) => e !== pick).map((e) => engine.comparePlans(thin(pick), thin(e))) : [];
  const rationale: string[] = [];
  if (pick) {
    const m = pick.verdict.simulated;
    const base = ranked.find((e) => e.plan.strategy === 'baseline_no_action');
    let line = `Recommended: ${pick.plan.title}: ${fmt(m.personHoursLost)} person-hours lost, ${fmt(m.hospitalIcuHoursLost)} ICU bed-hours, ${fmt(m.outageHours)} facility outage-hours, repair cost ${fmt(m.costSpent)}.`;
    if (base && base !== pick && base.verdict.simulated.personHoursLost > 0) {
      const pct = Math.round((1 - m.personHoursLost / base.verdict.simulated.personHoursLost) * 100);
      line += ` That is ${pct}% fewer person-hours than doing nothing (${fmt(base.verdict.simulated.personHoursLost)}).`;
    }
    rationale.push(line);
    const others = ranked.filter((e) => e !== pick);
    const alt = others.find((e) => e.plan.strategy !== 'baseline_no_action' && comparisons.find((c) => c.b === e.plan.id)?.deltas.some((d) => d.better !== 'tie')) ?? others.find((e) => e.plan.strategy !== 'baseline_no_action') ?? others[0];
    if (alt) rationale.push(tradeoffSentence(pick, alt));
    const opposing = others.find((e) => e !== alt && e.plan.strategy !== 'baseline_no_action' && e.verdict.simulated.hospitalIcuHoursLost < m.hospitalIcuHoursLost - 1e-9);
    if (opposing) rationale.push(`${opposing.plan.title} protects ICU better (${fmt(opposing.verdict.simulated.hospitalIcuHoursLost)} vs ${fmt(m.hospitalIcuHoursLost)} bed-hours) but loses ${fmt(opposing.verdict.simulated.personHoursLost - m.personHoursLost)} more person-hours.`);
  } else {
    rationale.push('No verified plan is available to recommend.');
  }
  if (rejected.length > 0) rationale.push(`The Verifier rejected ${rejected.length} plan${rejected.length === 1 ? '' : 's'} (${[...new Set(rejected.flatMap((r) => r.violations.filter((v) => v.severity === 'error').map((v) => v.rule)))].join(', ')}); they are not offered as options.`);
  return { ranking: ranked.map((e) => e.plan.id), recommendedPlanId: pick?.plan.id ?? null, paretoFront, comparisons, rationale };
}
