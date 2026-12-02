/**
 * P3 - Determinism (spec: .kiro/specs/cascade-engine/design.md#P3, requirements R1.2, R6.1).
 * P3a: generateCity is deterministic. P3b: same (city, scenario, action log) => deep-equal frames, events, metrics.
 */
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { arbActionLog, arbCityWithFailures, arbSeed, arbSize, FC_PARAMS } from '../support/arbitraries';
import { engine, simulate } from '../support/helpers';

describe('P3 determinism', () => {
  it('P3a generateCity(seed, size) is deep-equal across calls', () => {
    fc.assert(fc.property(arbSeed, arbSize, (seed, size) => {
        expect(engine.generateCity(seed, size)).toEqual(engine.generateCity(seed, size));
      }),
      FC_PARAMS,
    );
  });
  it('P3b simulations with the same log are identical', () => {
    fc.assert(
      fc.property(
        arbCityWithFailures().chain((c) => fc.tuple(fc.constant(c), arbActionLog(c))),
        ([c, log]) => {
          const a = simulate(c.city, c.scenario, log);
          const b = simulate(c.city, c.scenario, log);
          expect(a.getFrames()).toEqual(b.getFrames());
          expect(a.getMetrics()).toEqual(b.getMetrics());
          expect(a.getLog()).toEqual(b.getLog());
        },
      ),
      FC_PARAMS,
    );
  });
});
