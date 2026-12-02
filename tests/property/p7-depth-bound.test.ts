/**
 * P7 - Cascade depth is bounded (spec: .kiro/specs/cascade-engine/design.md#P7, requirement R2.4).
 * Every cascade_failure.depth <= longestDependencyPath(city) <= MAX_KIND_RANK, and depth = cause depth + 1.
 */
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { MAX_KIND_RANK } from '../../src/contracts';
import { arbActionLog, arbCityWithFailures, FC_PARAMS } from '../support/arbitraries';
import { engine, simulate } from '../support/helpers';

describe('P7 cascade depth bound', () => {
  it('depth never exceeds the longest dependency chain', () => {
    fc.assert(
      fc.property(
        arbCityWithFailures(['small', 'medium', 'large'], 12).chain((c) => fc.tuple(fc.constant(c), arbActionLog(c))),
        ([c, log]) => {
          const longest = engine.longestDependencyPath(c.city);
          expect(longest).toBeLessThanOrEqual(MAX_KIND_RANK);
          const sim = simulate(c.city, c.scenario, log);
          for (const f of sim.getFrames()) {
            for (const e of f.events) if (e.kind === 'cascade_failure') expect(e.depth).toBeLessThanOrEqual(longest);
            for (const n of c.city.nodes) {
              const d = f.nodes[n.id]!.cascadeDepth;
              if (d !== null) expect(d).toBeLessThanOrEqual(longest);
            }
          }
          expect(sim.getMetrics().cascadeDepth).toBeLessThanOrEqual(longest);
        },
      ),
      FC_PARAMS,
    );
  });
});
