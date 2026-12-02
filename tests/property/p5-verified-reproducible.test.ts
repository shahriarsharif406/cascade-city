/**
 * P5 - Verified plans reproduce their claims (spec: .kiro/specs/cascade-engine/design.md#P5, agent-planner R3).
 * Every verified plan satisfies metricsEqual(plan.claimed, evaluatePlan(plan).metrics); evaluatePlan is pure.
 */
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { metricsEqual } from '../../src/contracts';
import { arbAgentCase, AGENT_PARAMS, memoRun } from '../support/council';
import { FC_PARAMS } from '../support/arbitraries';
import { engine } from '../support/helpers';

describe('P5 verified plans reproduce their claims', () => {
  it('claimed === simulated for every verified plan; evaluation is pure', () => {
    fc.assert(
      fc.property(arbAgentCase, (c) => {
        const { outcome } = memoRun(c);
        for (const plan of outcome.verifiedPlans) {
          expect(outcome.verdicts[plan.id]!.status).toBe('verified');
          expect(plan.claimed).not.toBeNull();
          const a = engine.evaluatePlan(c.city, c.scenario, plan);
          const b = engine.evaluatePlan(c.city, c.scenario, plan);
          expect(metricsEqual(plan.claimed!, a.metrics)).toBe(true);
          expect(a).toEqual(b);
        }
      }),
      { ...FC_PARAMS, ...AGENT_PARAMS(FC_PARAMS) },
    );
  });
});
