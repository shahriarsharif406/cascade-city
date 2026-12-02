/**
 * P10 - Metric consistency (spec: .kiro/specs/cascade-engine/design.md#P10, requirement R5).
 * frames.length === horizonTicks + 1; 0 <= served <= total; every metric equals the contract formula recomputed from frames.
 */
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { TICK_HOURS } from '../../src/contracts';
import { arbActionLog, arbCityWithFailures, FC_PARAMS } from '../support/arbitraries';
import { simulate } from '../support/helpers';

describe('P10 metric consistency', () => {
  it('metrics equal the formulas recomputed from frames', () => {
    fc.assert(
      fc.property(
        arbCityWithFailures().chain((c) => fc.tuple(fc.constant(c), arbActionLog(c))),
        ([c, log]) => {
          const sim = simulate(c.city, c.scenario, log);
          const frames = sim.getFrames();
          const m = sim.getMetrics();
          const total = c.city.nodes.filter((n) => n.kind === 'district').reduce((s, n) => s + n.population, 0);
          expect(frames).toHaveLength(c.scenario.horizonHours * 4 + 1);
          frames.forEach((f, t) => expect(f.tick).toBe(t));
          expect(m.totalPopulation).toBe(total);
          expect(m.peopleServedOverTime).toHaveLength(frames.length);
          let phl = 0;
          let icu = 0;
          let outage = 0;
          let peak = 0;
          let exhausted = 0;
          let cost = 0;
          let depth = 0;
          let lastDown = -1;
          frames.forEach((f, t) => {
            const served = c.city.nodes.filter((n) => n.kind === 'district' && ['operational', 'on_backup'].includes(f.nodes[n.id]!.status)).reduce((s, n) => s + n.population, 0);
            expect(served).toBe(f.peopleServed);
            expect(m.peopleServedOverTime[t]).toBe(served);
            expect(served).toBeGreaterThanOrEqual(0);
            expect(served).toBeLessThanOrEqual(total);
            phl += (total - served) * TICK_HOURS;
            const down = c.city.nodes.filter((n) => ['failed', 'down_dependency'].includes(f.nodes[n.id]!.status));
            icu += down.filter((n) => n.kind === 'hospital').reduce((s, n) => s + n.icuBeds, 0) * TICK_HOURS;
            outage += down.length * TICK_HOURS;
            peak = Math.max(peak, down.length);
            if (down.length > 0) lastDown = t;
            for (const e of f.events) {
              if (e.kind === 'backup_exhausted') exhausted++;
              if (e.kind === 'repair_started') cost += e.cost;
              if (e.kind === 'cascade_failure') depth = Math.max(depth, e.depth);
            }
          });
          expect(m.personHoursLost).toBeCloseTo(phl, 6);
          expect(m.hospitalIcuHoursLost).toBeCloseTo(icu, 6);
          expect(m.outageHours).toBeCloseTo(outage, 6);
          expect(m.nodesDownPeak).toBe(peak);
          expect(m.backupsExhausted).toBe(exhausted);
          expect(m.costSpent).toBe(cost);
          expect(m.cascadeDepth).toBe(depth);
          expect(m.fullRestoreHours).toEqual(lastDown < 0 ? 0 : lastDown === frames.length - 1 ? null : (lastDown + 1) * TICK_HOURS);
        },
      ),
      FC_PARAMS,
    );
  });
});
