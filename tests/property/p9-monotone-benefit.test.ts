/**
 * P9 - Monotone benefit (spec: .kiro/specs/cascade-engine/design.md#P9, expected property).
 * With unlimited budget, appending one valid repair to the END of the plan never lowers peopleServedOverTime[t] for any t.
 * See the design doc's P9 section for the model reason behind the restated form and regressions.test.ts for the shrunk case.
 */
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { PlanAction } from '../../src/contracts';
import { arbCityWithFailures, FC_PARAMS, type CityCase } from '../support/arbitraries';
import { check } from '../support/check';
import { capableCrews, engine, makePlan } from '../support/helpers';

describe('P9 monotone benefit', () => {
  it('appending a valid repair never lowers service at any tick', () => {
    fc.assert(
      fc.property(
        arbCityWithFailures(['small', 'medium'], 6).chain((c) =>
          fc.tuple(fc.constant(c), fc.shuffledSubarray([...c.scenario.initialFailures], { minLength: c.scenario.initialFailures.length }), fc.array(fc.nat(), { minLength: 8, maxLength: 8 }), fc.nat()),
        ),
        ([raw, order, picks, cutRaw]) => {
          const c: CityCase = { city: raw.city, scenario: { ...raw.scenario, resources: { budget: 100000, mobileGenerators: 4, fuelUnits: 4 } } };
          const workable = order.filter((id) => capableCrews(c, id).length > 0);
          fc.pre(workable.length >= 1);
          const cut = cutRaw % workable.length;
          const toAction = (id: string, i: number): PlanAction => {
            const crews = capableCrews(c, id);
            return { kind: 'repair', nodeId: id, crewId: crews[picks[i % picks.length]! % crews.length]!.id };
          };
          const base = workable.slice(0, cut).map(toAction);
          const extended = [...base, toAction(workable[cut]!, cut)];
          const a = engine.evaluatePlan(c.city, c.scenario, makePlan(c.scenario, base));
          const b = engine.evaluatePlan(c.city, c.scenario, makePlan(c.scenario, extended));
          const sa = a.metrics.peopleServedOverTime;
          const sb = b.metrics.peopleServedOverTime;
          for (let t = 0; t < sa.length; t++) check(sb[t]! >= sa[t]!, () => `served dropped at tick ${t}: ${sa[t]} -> ${sb[t]}`);
          expect(b.violations.filter((v) => v.severity === 'error')).toEqual([]);
        },
      ),
      FC_PARAMS,
    );
  });
});
