/**
 * P14 - Verifier is not a rubber stamp (spec: .kiro/specs/agent-planner/design.md#P14, requirement R3).
 * For a verified plan, each mutation class is rejected with its rule id: perturbed claim (R11), unknown node (R1),
 * wrong-skill crew (R3), exceeded budget (R6). Mutated plans are never 'verified'.
 */
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { verify } from '../../src/agents/verifier';
import { SCALAR_METRIC_KEYS, type PlanAction, type RuleId } from '../../src/contracts';
import { arbCityWithFailures, FC_PARAMS, type CityCase } from '../support/arbitraries';
import { capableCrews, engine, makePlan } from '../support/helpers';

const has = (v: ReturnType<typeof verify>, rule: RuleId): boolean => v.violations.some((x) => x.rule === rule && x.severity === 'error');

describe('P14 verifier is not a rubber stamp', () => {
  it('rejects each mutation class with the matching rule', () => {
    fc.assert(
      fc.property(
        arbCityWithFailures(['small', 'medium'], 5).chain((c) => fc.tuple(fc.constant(c), fc.constantFrom(...SCALAR_METRIC_KEYS), fc.constantFrom(-1, 1), fc.nat())),
        ([raw, key, sign, pick]) => {
          const c: CityCase = { city: raw.city, scenario: { ...raw.scenario, resources: { budget: 100000, mobileGenerators: 3, fuelUnits: 3 } } };
          const actions: PlanAction[] = [];
          for (const id of c.scenario.initialFailures) {
            const crews = capableCrews(c, id);
            if (crews.length > 0) actions.push({ kind: 'repair', nodeId: id, crewId: crews[pick % crews.length]!.id });
          }
          fc.pre(actions.length > 0);
          const plan = makePlan(c.scenario, actions, c.city);
          const good = verify(engine, c.city, c.scenario, plan);
          expect(good.status).toBe('verified');
          expect(good.claimMatches).toBe(true);

          // R11: perturb any scalar claim
          const claimed = { ...plan.claimed!, [key]: plan.claimed![key] + sign * 1 + (key === 'cascadeDepth' || key === 'backupsExhausted' ? 0 : sign * 0.5) };
          const r11 = verify(engine, c.city, c.scenario, { ...plan, claimed });
          expect(r11.status).toBe('rejected');
          expect(has(r11, 'R11_CLAIM_REPRODUCED')).toBe(true);
          // R11: missing claim
          expect(has(verify(engine, c.city, c.scenario, { ...plan, claimed: null }), 'R11_CLAIM_REPRODUCED')).toBe(true);

          // R1: unknown node
          const r1 = verify(engine, c.city, c.scenario, { ...plan, actions: [...actions, { kind: 'repair', nodeId: 'zzz-99', crewId: actions[0]!.crewId }] });
          expect(r1.status).toBe('rejected');
          expect(has(r1, 'R1_KNOWN_NODES')).toBe(true);

          // R2: unknown crew
          expect(has(verify(engine, c.city, c.scenario, { ...plan, actions: [...actions, { kind: 'repair', nodeId: actions[0]!.nodeId, crewId: 'crew-99' }] }), 'R2_KNOWN_CREWS')).toBe(true);

          // R3: wrong skill (needs a damaged non-general node and a crew of another skill)
          const wrong = c.scenario.initialFailures
            .map((id) => ({ id, node: c.city.nodes.find((n) => n.id === id)! }))
            .filter((x) => x.node.repair.skill !== 'general')
            .flatMap((x) => c.scenario.crews.filter((cr) => cr.skill !== x.node.repair.skill).map((cr) => ({ id: x.id, crew: cr.id })))[0];
          if (wrong) {
            const r3 = verify(engine, c.city, c.scenario, { ...plan, actions: [{ kind: 'repair', nodeId: wrong.id, crewId: wrong.crew }] });
            expect(r3.status).toBe('rejected');
            expect(has(r3, 'R3_CREW_SKILL')).toBe(true);
          }

          // R6: budget exceeded
          const cost = plan.actions.reduce((s, a) => s + c.city.nodes.find((n) => n.id === a.nodeId)!.repair.cost, 0);
          const poor = { ...c.scenario, resources: { ...c.scenario.resources, budget: cost - 1 } };
          const r6 = verify(engine, c.city, poor, plan);
          expect(r6.status).toBe('rejected');
          expect(has(r6, 'R6_BUDGET')).toBe(true);

          // R7: more generators than stock
          const gens: PlanAction[] = [...actions, ...Array.from({ length: 4 }, (): PlanAction => ({ kind: 'deploy_generator', nodeId: c.city.nodes[0]!.id, crewId: actions[0]!.crewId }))];
          expect(has(verify(engine, c.city, c.scenario, { ...plan, actions: gens }), 'R7_GENERATORS')).toBe(true);
        },
      ),
      FC_PARAMS,
    );
  });
});
