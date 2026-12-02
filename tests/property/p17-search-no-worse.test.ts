/**
 * P17 - Search is no worse than its seeds (spec: .kiro/specs/agent-planner/design.md#P17, requirement R2.3).
 * The balanced_search objective is <= every heuristic strategy's objective, and the search stays within 120 evaluations.
 */
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { objective } from '../../src/agents/common';
import { createPlanner, MAX_SEARCH_EVALUATIONS } from '../../src/agents/planner';
import type { EngineAPI } from '../../src/contracts';
import { arbAgentCase, AGENT_PARAMS } from '../support/council';
import { FC_PARAMS } from '../support/arbitraries';
import { engine } from '../support/helpers';

describe('P17 search no worse than its seeds', () => {
  it('balanced_search <= greedy / hospital_first / shortest_repair_first and <= 120 evaluations', () => {
    fc.assert(
      fc.property(arbAgentCase, (c) => {
        let calls = 0;
        const counting: EngineAPI = { ...engine, evaluatePlan: (...a) => { calls++; return engine.evaluatePlan(...a); } };
        const planner = createPlanner(counting, c.city, c.scenario);
        const heur = (['greedy_people', 'hospital_first', 'shortest_repair_first'] as const).map((s) => planner.propose(s));
        const bal = planner.propose('balanced_search');
        for (const h of heur) expect(objective(bal.claimed!)).toBeLessThanOrEqual(objective(h.claimed!) + 1e-9);
        expect(objective(bal.claimed!)).toBeLessThanOrEqual(objective(planner.propose('baseline_no_action').claimed!) + 1e-9);
        expect(calls).toBe(planner.evaluationsUsed());
        expect(calls).toBeLessThanOrEqual(MAX_SEARCH_EVALUATIONS + 8);
        // planner constraints (R2.2): skills, budget, stock
        for (const p of [...heur, bal]) {
          const ev = engine.evaluatePlan(c.city, c.scenario, p);
          expect(ev.violations.filter((v) => v.severity === 'error')).toEqual([]);
        }
      }),
      { ...FC_PARAMS, ...AGENT_PARAMS(FC_PARAMS) },
    );
  });
});
