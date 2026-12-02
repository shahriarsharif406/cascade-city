/** Shrunk counterexamples kept as regressions (.kiro/steering/testing.md rule 4). Name = property + seed. */
import { describe, expect, it } from 'vitest';
import { engine, simulate } from '../support/helpers';
import { arbCityWithFailures } from '../support/arbitraries';
import { defaultScenario } from '../../src/contracts';
import fc from 'fast-check';

describe('regressions', () => {
  it('P12 seed -2569805: layout never emits -0, so JSON snapshots round-trip losslessly', () => {
    for (const seed of [4068943407, 0, 1, 2, 3]) {
      for (const size of ['small', 'medium', 'large'] as const) {
        const city = engine.generateCity(seed, size);
        expect(JSON.parse(JSON.stringify(city))).toEqual(city);
        for (const n of city.nodes) {
          expect(Object.is(n.position.x, -0)).toBe(false);
          expect(Object.is(n.position.z, -0)).toBe(false);
        }
        expect(Object.is(city.depot.x, -0) || Object.is(city.depot.z, -0)).toBe(false);
      }
    }
  });
  it('P1 seed 384675112: mobile generators appended to a node are part of its runtime backups', () => {
    // The shrunk case deployed a generator on a district; the covering backup lives in state.backups, not in the city spec.
    const city = engine.generateCity(4294967286, 'small');
    const sc = { ...defaultScenario(4294967286, 'small'), initialFailures: ['ppl-01'], planStartTick: 0, crews: [{ id: 'crew-1', skill: 'telecom' as const }] };
    const sim = simulate(city, sc, [{ tick: 0, action: { kind: 'deploy_generator', nodeId: 'dst-01', crewId: 'crew-1' } }]);
    const rt = sim.getState().nodes['dst-01']!;
    expect(rt.backups.at(-1)).toMatchObject({ source: 'mobile', kind: 'generator', capacityHours: 24 });
  });
  it('arbitrary cases always reference real nodes (generator of cases is sound)', () => {
    fc.assert(fc.property(arbCityWithFailures(), (c) => c.scenario.initialFailures.every((id) => c.city.nodes.some((n) => n.id === id))), { numRuns: 20 });
  });
});
