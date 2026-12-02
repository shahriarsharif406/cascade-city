/**
 * P11 - Quiet city (spec: .kiro/specs/cascade-engine/design.md#P11).
 * No failures and no actions => every node operational at every tick, zero events, fullRestoreHours === 0.
 */
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { check } from '../support/check';
import { arbSeed, arbSize, FC_PARAMS } from '../support/arbitraries';
import { cityFor, simulate } from '../support/helpers';
import { defaultScenario } from '../../src/contracts';

describe('P11 quiet city', () => {
  it('nothing happens without a failure', () => {
    fc.assert(
      fc.property(arbSeed, arbSize, fc.constantFrom(6, 24, 48), (seed, size, h) => {
        const city = cityFor(seed, size);
        const sim = simulate(city, { ...defaultScenario(seed, size), horizonHours: h });
        for (const f of sim.getFrames()) {
          check(f.events.length === 0, () => `unexpected events at tick ${f.tick}`);
          for (const n of city.nodes) check(f.nodes[n.id]!.status === 'operational', () => `${n.id} not operational at tick ${f.tick}`);
        }
        const m = sim.getMetrics();
        expect(m.fullRestoreHours).toBe(0);
        expect(m.personHoursLost).toBe(0);
        expect(m.cascadeDepth).toBe(0);
      }),
      FC_PARAMS,
    );
  });
});
