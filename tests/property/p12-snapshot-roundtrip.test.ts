/**
 * P12 - Snapshot round-trip (spec: .kiro/specs/cascade-engine/design.md#P12, requirements R6.2, R6.3).
 * restore(JSON.parse(JSON.stringify(snapshotAt(t)))) then re-applying the same later actions equals the uninterrupted run.
 */
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { createSimulation } from '../../src/engine/simulation';
import { arbActionLog, arbCityWithFailures, FC_PARAMS } from '../support/arbitraries';

describe('P12 snapshot round trip', () => {
  it('restore + same subsequent actions reproduces the original continuation', () => {
    fc.assert(
      fc.property(
        arbCityWithFailures().chain((c) => fc.tuple(fc.constant(c), arbActionLog(c), fc.nat({ max: c.scenario.horizonHours * 4 }))),
        ([c, log, cut]) => {
          const drive = (sim: ReturnType<typeof createSimulation>, from: number): void => {
            for (let t = from; t <= sim.getState().horizonTicks; t++) {
              for (const l of log) if (l.tick === t) sim.applyAction(l.action);
              sim.run(t);
            }
          };
          const full = createSimulation(c.city, c.scenario, { snapshots: true });
          drive(full, 0);
          const other = createSimulation(c.city, c.scenario, { snapshots: true });
          drive(other, 0);
          const snap = JSON.parse(JSON.stringify(other.snapshotAt(cut)));
          other.restore(snap);
          expect(other.getState().tick).toBe(cut);
          drive(other, cut + 1);
          expect(other.getFrames()).toEqual(full.getFrames());
          expect(other.getMetrics()).toEqual(full.getMetrics());
          expect(other.getLog()).toEqual(full.getLog());
          expect(JSON.parse(JSON.stringify(other.getState()))).toEqual(other.getState());
        },
      ),
      FC_PARAMS,
    );
  });
});
