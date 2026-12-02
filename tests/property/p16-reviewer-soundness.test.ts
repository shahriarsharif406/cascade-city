/**
 * P16 - Reviewer soundness (spec: .kiro/specs/agent-planner/design.md#P16, requirement R4).
 * recommendedPlanId is on the Pareto front and verified; the Pareto front is exactly the non-dominated verified plans;
 * baseline is never recommended while a verified plan dominates it; ranking follows the objective with ties by plan id.
 */
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { objective } from '../../src/agents/common';
import { dominates } from '../../src/agents/reviewer';
import { arbAgentCase, AGENT_PARAMS, memoRun } from '../support/council';
import { FC_PARAMS } from '../support/arbitraries';

describe('P16 reviewer soundness', () => {
  it('recommendation is verified, Pareto-optimal and consistent with the ranking', () => {
    fc.assert(
      fc.property(arbAgentCase, (c) => {
        const { outcome } = memoRun(c);
        const r = outcome.review;
        const metrics = new Map(outcome.verifiedPlans.map((p) => [p.id, outcome.verdicts[p.id]!.simulated]));
        expect(r.recommendedPlanId).not.toBeNull();
        expect(metrics.has(r.recommendedPlanId!)).toBe(true);
        expect(r.paretoFront).toContain(r.recommendedPlanId);
        for (const id of r.paretoFront) for (const [qid, q] of metrics) if (qid !== id) expect(dominates(q, metrics.get(id)!)).toBe(false);
        for (const [id, m] of metrics) if (!r.paretoFront.includes(id)) expect([...metrics.entries()].some(([qid, q]) => qid !== id && dominates(q, m))).toBe(true);
        const base = outcome.verifiedPlans.find((p) => p.strategy === 'baseline_no_action');
        if (base && r.recommendedPlanId === base.id) for (const [id, m] of metrics) if (id !== base.id) expect(dominates(m, metrics.get(base.id)!)).toBe(false);
        const objs = r.ranking.map((id) => objective(metrics.get(id)!));
        for (let i = 1; i < objs.length; i++) {
          expect(objs[i]!).toBeGreaterThanOrEqual(objs[i - 1]! - 1e-9);
          if (Math.abs(objs[i]! - objs[i - 1]!) <= 1e-9) expect(r.ranking[i]! > r.ranking[i - 1]!).toBe(true);
        }
        expect(r.rationale.length).toBeGreaterThan(0);
      }),
      { ...FC_PARAMS, ...AGENT_PARAMS(FC_PARAMS) },
    );
  });
});
