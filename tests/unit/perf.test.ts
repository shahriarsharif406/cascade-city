/** Engine task 9 + agent task 7: performance budgets (spec: cascade-engine R9.1, agent-planner R5.3). */
import { describe, expect, it } from 'vitest';
import { PRESETS } from '../../src/scenarios';
import { deliberateAll } from '../support/council';
import { engine, makePlan } from '../support/helpers';

const hero = PRESETS.find((p) => p.id === 'substation_out')!.scenario;
const city = engine.generateCity(hero.seed, 'medium');

describe('performance', () => {
  it('medium city, 48 h evaluation: median of 20 runs < 15 ms', () => {
    const plan = makePlan(hero, [{ kind: 'repair', nodeId: 'sub-04', crewId: 'crew-1' }, { kind: 'deploy_generator', nodeId: 'dst-01', crewId: 'crew-2' }]);
    for (let i = 0; i < 30; i++) engine.evaluatePlan(city, hero, plan); // JIT warm-up (cold first runs are ~8-11 ms)
    const times: number[] = [];
    for (let i = 0; i < 20; i++) {
      const t0 = performance.now();
      const ev = engine.evaluatePlan(city, hero, plan);
      times.push(performance.now() - t0);
      expect(ev.frames).toHaveLength(193);
    }
    times.sort((a, b) => a - b);
    const median = times[10]!;
    console.info(`[perf] evaluatePlan medium 48h median ${median.toFixed(2)} ms (min ${times[0]!.toFixed(2)}, max ${times[19]!.toFixed(2)})`);
    expect(median).toBeLessThan(15);
  });
  it('medium city, full deliberation < 1.5 s', () => {
    const t0 = performance.now();
    const { outcome } = deliberateAll({ city, scenario: hero });
    const ms = performance.now() - t0;
    console.info(`[perf] deliberation medium hero ${ms.toFixed(0)} ms`);
    expect(outcome.verifiedPlans.length).toBe(5);
    expect(ms).toBeLessThan(1500);
  });
  it('double_hit on a large city still deliberates in under 1.5 s', () => {
    const sc = { ...PRESETS.find((p) => p.id === 'double_hit')!.scenario, citySize: 'large' as const };
    const big = engine.generateCity(sc.seed, 'large');
    const ids = new Set(big.nodes.map((n) => n.id));
    const scenario = { ...sc, initialFailures: sc.initialFailures.filter((i) => ids.has(i)) };
    const t0 = performance.now();
    deliberateAll({ city: big, scenario });
    expect(performance.now() - t0).toBeLessThan(1500);
  });
});
