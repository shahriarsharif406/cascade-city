/**
 * P1 - Requirement soundness (spec: .kiro/specs/cascade-engine/design.md#P1, requirements R2.2-R2.4, R3.1).
 * operational => all hard groups satisfied; on_backup => every unsatisfied hard group covered by a backup that had
 * remaining > 0 at the start of the tick; down_dependency => some unsatisfied group is uncovered; failed <=> damaged.
 */
import fc from 'fast-check';
import { describe, it } from 'vitest';
import { isFunctional, isHardResource, type NodeStatus } from '../../src/contracts';
import { createSimulation } from '../../src/engine/simulation';
import { check } from '../support/check';
import { arbActionLog, arbCityWithFailures, FC_PARAMS } from '../support/arbitraries';

describe('P1 requirement soundness', () => {
  it('statuses obey the AND-of-OR rules with backups in every frame', () => {
    fc.assert(
      fc.property(
        arbCityWithFailures().chain((c) => fc.tuple(fc.constant(c), arbActionLog(c))),
        ([c, log]) => {
          const sim = createSimulation(c.city, c.scenario, { snapshots: false });
          const horizon = sim.getState().horizonTicks;
          for (let t = 0; t <= horizon; t++) {
            for (const l of log) if (l.tick === t) sim.applyAction(l.action);
            const before = new Map(c.city.nodes.map((n) => [n.id, sim.getState().nodes[n.id]!.backups.map((b) => ({ covers: b.covers, rem: b.remainingHours }))]));
            const { frame } = sim.step();
            const touched = new Set(frame.events.filter((e) => e.kind === 'refueled' || e.kind === 'generator_deployed').map((e) => e.nodeId));
            const status = (id: string): NodeStatus => frame.nodes[id]!.status;
            const damaged = sim.getState().nodes;
            for (const n of c.city.nodes) {
              const s = status(n.id);
              check((s === 'failed') === damaged[n.id]!.damaged, () => `${n.id} failed<=>damaged at tick ${t}`);
              if (s === 'failed') continue;
              const unsat = n.requires.filter((g) => isHardResource(g.resource) && !g.anyOf.some((p) => isFunctional(status(p))));
              if (s === 'operational') check(unsat.length === 0, () => `${n.id} operational with unsatisfied group at tick ${t}`);
              if (touched.has(n.id)) continue; // backups changed in step 2 of this tick: "start of tick" differs
              const rem = before.get(n.id)!;
              const covered = (res: string) => rem.some((b) => b.covers === res && b.rem > 0);
              if (s === 'on_backup') {
                check(unsat.length > 0, () => `${n.id} on_backup without need at tick ${t}`);
                for (const g of unsat) check(covered(g.resource), () => `${n.id} on_backup but ${g.resource} uncovered at tick ${t}`);
              }
              if (s === 'down_dependency') {
                check(unsat.length > 0 && unsat.some((g) => !covered(g.resource)), () => `${n.id} down_dependency but fully supplied at tick ${t}`);
              }
            }
          }
        },
      ),
      FC_PARAMS,
    );
  });
});
