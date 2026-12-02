/**
 * Shared fast-check arbitraries - OWNER: Coder A (seeded by the architect).
 * Extend here (arbCity, arbPlan, arbActionLog...) so every property test reuses the same generators.
 */
import fc from 'fast-check';
import { CREW_SKILLS, crewsFromSkills, type CityGraph, type CitySize, type PlanAction, type Scenario, type UserAction } from '../../src/contracts';
import { cityFor } from './helpers';

export const arbSeed = fc.integer({ min: 0, max: 0xffffffff });
export const arbSize = fc.constantFrom<CitySize>('small', 'medium', 'large');
export const arbNodeId = fc
  .tuple(fc.constantFrom('ppl', 'sub', 'tel', 'trf', 'wtp', 'pmp', 'wtr', 'hsp', 'fir', 'dst'), fc.integer({ min: 1, max: 24 }))
  .map(([p, n]) => `${p}-${String(n).padStart(2, '0')}`);

export const arbScenario: fc.Arbitrary<Scenario> = fc.record({
  version: fc.constant(1 as const),
  seed: arbSeed,
  citySize: arbSize,
  initialFailures: fc.array(arbNodeId, { maxLength: 15 }),
  crews: fc.array(fc.constantFrom(...CREW_SKILLS), { minLength: 0, maxLength: 10 }).map(crewsFromSkills),
  resources: fc.record({
    budget: fc.integer({ min: -10, max: 20_000 }),
    mobileGenerators: fc.integer({ min: -2, max: 20 }),
    fuelUnits: fc.integer({ min: -2, max: 40 }),
  }),
  horizonHours: fc.integer({ min: 0, max: 200 }),
  planStartTick: fc.integer({ min: -5, max: 1000 }),
});

/** Global fast-check settings: fixed seed in CI for reproducibility, override with FC_SEED. */
export const FC_PARAMS = {
  numRuns: Number(process.env['FC_RUNS'] ?? 200),
  ...(process.env['FC_SEED'] ? { seed: Number(process.env['FC_SEED']) } : {}),
} as const;

/** A generated city plus a valid scenario with real failures (small/medium; large is smoke-tested separately). */
export interface CityCase {
  readonly city: CityGraph;
  readonly scenario: Scenario;
}

export function arbCityWithFailures(sizes: readonly CitySize[] = ['small', 'medium'], maxFailures = 6): fc.Arbitrary<CityCase> {
  return fc
    .record({
      seed: arbSeed,
      size: fc.constantFrom(...sizes),
      failures: fc.array(fc.nat(), { minLength: 0, maxLength: maxFailures }),
      skills: fc.array(fc.constantFrom(...CREW_SKILLS), { minLength: 1, maxLength: 5 }),
      budget: fc.integer({ min: 0, max: 3000 }),
      gens: fc.integer({ min: 0, max: 4 }),
      fuel: fc.integer({ min: 0, max: 5 }),
      horizonHours: fc.constantFrom(12, 24, 48),
      planStart: fc.integer({ min: 0, max: 24 }),
    })
    .map((r) => {
      const city = cityFor(r.seed, r.size);
      const ids = [...new Set(r.failures.map((i) => city.nodes[i % city.nodes.length]!.id))].sort();
      const scenario: Scenario = {
        version: 1,
        seed: r.seed,
        citySize: r.size,
        initialFailures: ids,
        crews: crewsFromSkills(r.skills),
        resources: { budget: r.budget, mobileGenerators: r.gens, fuelUnits: r.fuel },
        horizonHours: r.horizonHours,
        planStartTick: r.planStart,
      };
      return { city, scenario };
    });
}

/** Raw action picks resolved against a case: mostly-valid repairs plus some deploy/refuel actions. */
export const arbActionPicks = fc.array(fc.record({ kind: fc.constantFrom('repair', 'repair', 'repair', 'refuel', 'deploy_generator'), node: fc.nat(), crew: fc.nat() }), { maxLength: 8 });

export function arbPlanFor(c: CityCase): fc.Arbitrary<PlanAction[]> {
  return arbActionPicks.map((picks) =>
    picks.map((p): PlanAction => {
      const damaged = c.scenario.initialFailures;
      const nodeId = p.kind === 'repair' && damaged.length > 0 ? damaged[p.node % damaged.length]! : c.city.nodes[p.node % c.city.nodes.length]!.id;
      const crewId = c.scenario.crews[p.crew % c.scenario.crews.length]!.id;
      return { kind: p.kind as PlanAction['kind'], nodeId, crewId };
    }),
  );
}

/** Random action log: actions taking effect at assorted ticks (injected failures and crew jobs). */
export function arbActionLog(c: CityCase): fc.Arbitrary<{ tick: number; action: UserAction }[]> {
  const horizon = c.scenario.horizonHours * 4;
  return fc
    .array(fc.record({ tick: fc.integer({ min: 0, max: Math.max(0, horizon - 1) }), inject: fc.boolean(), node: fc.nat(), crew: fc.nat(), kind: fc.constantFrom('repair', 'refuel', 'deploy_generator') }), { maxLength: 10 })
    .map((rows) =>
      rows.map((r) => {
        const nodeId = c.city.nodes[r.node % c.city.nodes.length]!.id;
        const action: UserAction = r.inject ? { kind: 'inject_failure', nodeId } : { kind: r.kind as PlanAction['kind'], nodeId, crewId: c.scenario.crews[r.crew % c.scenario.crews.length]!.id };
        return { tick: r.tick, action };
      }),
    );
}
