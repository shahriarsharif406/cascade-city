/**
 * P13 - Only verified plans surface (spec: .kiro/specs/agent-planner/design.md#P13, requirements R3.2, R4.1).
 * outcome.verifiedPlans all have verdict 'verified'; rejectedPlanIds never appear in review.ranking.
 * A fault-injecting engine (flaky replay / wrong claim) forces real rejections so the property is not vacuous.
 */
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { EngineAPI } from '../../src/contracts';
import { arbAgentCase, AGENT_PARAMS, deliberateAll, memoRun } from '../support/council';
import { FC_PARAMS } from '../support/arbitraries';
import { engine } from '../support/helpers';

function faulty(): EngineAPI {
  const calls = new Map<string, number>();
  return {
    ...engine,
    evaluatePlan: (city, scenario, plan) => {
      const ev = engine.evaluatePlan(city, scenario, plan);
      if (plan.id === 'draft') return ev;
      const n = (calls.get(plan.id) ?? 0) + 1;
      calls.set(plan.id, n);
      if (plan.strategy === 'greedy_people' && n === 2) return { ...ev, metrics: { ...ev.metrics, outageHours: ev.metrics.outageHours + 1 } }; // R12: replays differ
      if (plan.strategy === 'hospital_first') return { ...ev, metrics: { ...ev.metrics, personHoursLost: ev.metrics.personHoursLost + 7 } }; // R11: claim not reproduced
      return ev;
    },
  };
}

describe('P13 only verified plans surface', () => {
  it('honest engine: verified list and ranking are consistent', () => {
    fc.assert(
      fc.property(arbAgentCase, (c) => {
        const { outcome } = memoRun(c);
        for (const p of outcome.verifiedPlans) expect(outcome.verdicts[p.id]!.status).toBe('verified');
        for (const id of outcome.rejectedPlanIds) expect(outcome.review.ranking).not.toContain(id);
        expect(new Set(outcome.review.ranking)).toEqual(new Set(outcome.verifiedPlans.map((p) => p.id)));
      }),
      { ...FC_PARAMS, ...AGENT_PARAMS(FC_PARAMS) },
    );
  });

  it('fault-injected engine: rejected plans are listed, never ranked, and carry R7 (red team) or R11/R12', () => {
    fc.assert(
      fc.property(arbAgentCase, (c) => {
        fc.pre(c.scenario.initialFailures.length > 0);
        const { outcome } = deliberateAll(c, faulty());
        expect(outcome.rejectedPlanIds.length).toBeGreaterThanOrEqual(1);
        for (const id of outcome.rejectedPlanIds) {
          expect(outcome.review.ranking).not.toContain(id);
          expect(outcome.verifiedPlans.map((p) => p.id)).not.toContain(id);
          expect(outcome.verdicts[id]!.status).toBe('rejected');
          expect(outcome.verdicts[id]!.violations.some((v) => ['R7_GENERATORS', 'R11_CLAIM_REPRODUCED', 'R12_DETERMINISTIC_REPLAY'].includes(v.rule))).toBe(true);
        }
        for (const p of outcome.verifiedPlans) expect(outcome.verdicts[p.id]!.status).toBe('verified');
        expect(outcome.review.recommendedPlanId === null || outcome.review.ranking.includes(outcome.review.recommendedPlanId)).toBe(true);
      }),
      { ...FC_PARAMS, ...AGENT_PARAMS(FC_PARAMS) },
    );
  });
});
