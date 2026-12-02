/**
 * P2 - No spontaneous healing (spec: .kiro/specs/cascade-engine/design.md#P2, requirement R4.4).
 * `damaged` goes true -> false only on a tick that contains repair_completed for that node.
 */
import fc from 'fast-check';
import { describe, it } from 'vitest';
import { createSimulation } from '../../src/engine/simulation';
import { check } from '../support/check';
import { arbActionLog, arbCityWithFailures, FC_PARAMS } from '../support/arbitraries';

describe('P2 no spontaneous healing', () => {
  it('damaged only clears on repair_completed', () => {
    fc.assert(
      fc.property(
        arbCityWithFailures().chain((c) => fc.tuple(fc.constant(c), arbActionLog(c))),
        ([c, log]) => {
          const sim = createSimulation(c.city, c.scenario, { snapshots: false });
          let prev = new Map(c.city.nodes.map((n) => [n.id, false]));
          for (let t = 0; t <= sim.getState().horizonTicks; t++) {
            for (const l of log) if (l.tick === t) sim.applyAction(l.action);
            const { frame } = sim.step();
            const repaired = new Set(frame.events.filter((e) => e.kind === 'repair_completed').map((e) => e.nodeId));
            const now = new Map(c.city.nodes.map((n) => [n.id, sim.getState().nodes[n.id]!.damaged]));
            for (const [id, was] of prev) check(!(was && !now.get(id)) || repaired.has(id), () => `${id} healed without repair_completed at tick ${t}`);
            prev = now;
          }
        },
      ),
      FC_PARAMS,
    );
  });
});
