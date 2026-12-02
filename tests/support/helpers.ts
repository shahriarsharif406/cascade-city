/** Test helpers shared by unit and property tests (OWNER: Coder A). */
import { stableHash, type CityGraph, type CrewSpec, type Plan, type PlanAction, type Scenario, type Simulation, type UserAction } from '../../src/contracts';
import { createEngine } from '../../src/engine';
import { createSimulation } from '../../src/engine/simulation';

export const engine = createEngine();

const cityCache = new Map<string, CityGraph>();
export function cityFor(seed: number, size: 'small' | 'medium' | 'large'): CityGraph {
  const key = `${seed}:${size}`;
  let c = cityCache.get(key);
  if (!c) {
    c = engine.generateCity(seed, size);
    if (cityCache.size > 200) cityCache.clear();
    cityCache.set(key, c);
  }
  return c;
}

export function makePlan(scenario: Scenario, actions: readonly PlanAction[], claimedFrom?: CityGraph, strategy: Plan['strategy'] = 'greedy_people'): Plan {
  const plan: Plan = { id: `${strategy}:${scenario.seed}:${stableHash(actions)}`, strategy, title: 't', rationale: 'r', actions, claimed: null };
  if (!claimedFrom) return plan;
  return { ...plan, claimed: engine.evaluatePlan(claimedFrom, scenario, plan).metrics };
}

/** Run a simulation to the horizon, applying `schedule` actions so they take effect at their tick (sorted by tick). */
export function simulate(city: CityGraph, scenario: Scenario, schedule: readonly { tick: number; action: UserAction }[] = [], snapshots = false): Simulation {
  const sim = createSimulation(city, scenario, { snapshots });
  const horizon = sim.getState().horizonTicks;
  const sorted = [...schedule].sort((a, b) => a.tick - b.tick);
  for (let t = 0; t <= horizon; t++) {
    for (const s of sorted) if (s.tick === t) sim.applyAction(s.action);
    sim.run(t);
  }
  return sim;
}

/** Crews allowed to repair `nodeId` (skill match, or any crew for 'general' nodes). */
export function capableCrews(c: { city: CityGraph; scenario: Scenario }, nodeId: string): CrewSpec[] {
  const need = c.city.nodes.find((n) => n.id === nodeId)!.repair.skill;
  return c.scenario.crews.filter((cr) => need === 'general' || cr.skill === need);
}
