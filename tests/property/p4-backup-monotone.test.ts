/**
 * P4 - Backups drain monotonically (spec: .kiro/specs/cascade-engine/design.md#P4, requirement R3.3).
 * 0 <= remaining <= capacity; remaining never increases except on a tick with refueled/generator_deployed for that node.
 */
import fc from 'fast-check';
import { describe, it } from 'vitest';
import { createSimulation } from '../../src/engine/simulation';
import { check } from '../support/check';
import { arbActionLog, arbCityWithFailures, FC_PARAMS } from '../support/arbitraries';

describe('P4 backups drain monotonically', () => {
  it('remaining hours only rise through refuel or deploy', () => {
    fc.assert(
      fc.property(
        arbCityWithFailures().chain((c) => fc.tuple(fc.constant(c), arbActionLog(c))),
        ([c, log]) => {
          const sim = createSimulation(c.city, c.scenario, { snapshots: false });
          for (let t = 0; t <= sim.getState().horizonTicks; t++) {
            for (const l of log) if (l.tick === t) sim.applyAction(l.action);
            const before = new Map(c.city.nodes.map((n) => [n.id, sim.getState().nodes[n.id]!.backups.map((b) => b.remainingHours)]));
            const { frame } = sim.step();
            const refilled = new Set(frame.events.filter((e) => e.kind === 'refueled' || e.kind === 'generator_deployed').map((e) => e.nodeId));
            for (const n of c.city.nodes) {
              const now = sim.getState().nodes[n.id]!.backups;
              const was = before.get(n.id)!;
              now.forEach((b, i) => {
                check(b.remainingHours >= 0 && b.remainingHours <= b.capacityHours, () => `${n.id} backup ${i} out of range at tick ${t}`);
                check(!(i < was.length && b.remainingHours > was[i]!) || refilled.has(n.id), () => `${n.id} backup ${i} rose without refuel/deploy at tick ${t}`);
              });
            }
          }
        },
      ),
      FC_PARAMS,
    );
  });
});
