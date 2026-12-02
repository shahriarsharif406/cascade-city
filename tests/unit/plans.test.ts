/** Engine task 8: evaluatePlan, static rules R1-R10, assignments, comparePlans (spec: cascade-engine R8). */
import { describe, expect, it } from 'vitest';
import type { PlanAction, RuleId } from '../../src/contracts';
import { fixtureCity, fixtureScenario } from '../support/fixtures';
import { engine, makePlan } from '../support/helpers';

const city = fixtureCity();
const sc = fixtureScenario({ initialFailures: ['sub-01', 'wtp-01'] });
const rules = (actions: PlanAction[], over: Parameters<typeof fixtureScenario>[0] = {}): RuleId[] =>
  engine.evaluatePlan(city, fixtureScenario({ initialFailures: ['sub-01', 'wtp-01'], ...over }), makePlan(sc, actions)).violations.map((v) => v.rule);

describe('evaluatePlan rules', () => {
  const ok: PlanAction[] = [{ kind: 'repair', nodeId: 'sub-01', crewId: 'crew-1' }, { kind: 'repair', nodeId: 'wtp-01', crewId: 'crew-2' }];
  it('a well-formed plan has no violations', () => expect(rules(ok)).toEqual([]));
  it('R1 unknown node / R2 unknown crew', () => {
    expect(rules([{ kind: 'repair', nodeId: 'zzz-01', crewId: 'crew-1' }])).toContain('R1_KNOWN_NODES');
    expect(rules([{ kind: 'repair', nodeId: 'sub-01', crewId: 'crew-7' }])).toContain('R2_KNOWN_CREWS');
  });
  it('R3 crew skill', () => expect(rules([{ kind: 'repair', nodeId: 'sub-01', crewId: 'crew-2' }])).toContain('R3_CREW_SKILL'));
  it('R4 duplicate repair / R5 undamaged target', () => {
    expect(rules([...ok, { kind: 'repair', nodeId: 'sub-01', crewId: 'crew-1' }])).toContain('R4_NO_DUPLICATE_REPAIR');
    expect(rules([{ kind: 'repair', nodeId: 'dst-01', crewId: 'crew-1' }])).toContain('R5_REPAIR_TARGET_DAMAGED');
  });
  it('R6 budget, R7 generators, R8 fuel, R9 refuel needs a generator', () => {
    expect(rules(ok, { resources: { budget: 150, mobileGenerators: 0, fuelUnits: 0 } })).toContain('R6_BUDGET');
    const gen = (n: number): PlanAction[] => Array.from({ length: n }, () => ({ kind: 'deploy_generator', nodeId: 'dst-01', crewId: 'crew-1' }));
    expect(rules(gen(2))).toContain('R7_GENERATORS');
    const fuel: PlanAction[] = [{ kind: 'refuel', nodeId: 'hsp-01', crewId: 'crew-1' }, { kind: 'refuel', nodeId: 'hsp-01', crewId: 'crew-1' }];
    expect(rules(fuel)).toContain('R8_FUEL');
    expect(rules([{ kind: 'refuel', nodeId: 'dst-01', crewId: 'crew-1' }])).toContain('R9_REFUEL_HAS_GENERATOR');
    expect(rules([{ kind: 'deploy_generator', nodeId: 'dst-01', crewId: 'crew-1' }, { kind: 'refuel', nodeId: 'dst-01', crewId: 'crew-1' }])).not.toContain('R9_REFUEL_HAS_GENERATOR');
  });
  it('R10 (warning) reports actions skipped in simulation', () => {
    const ev = engine.evaluatePlan(city, fixtureScenario({ initialFailures: ['sub-01'], resources: { budget: 10, mobileGenerators: 0, fuelUnits: 0 } }), makePlan(sc, [{ kind: 'repair', nodeId: 'sub-01', crewId: 'crew-1' }]));
    expect(ev.violations.map((v) => [v.rule, v.severity])).toEqual([['R6_BUDGET', 'error'], ['R10_NO_SKIPPED_ACTIONS', 'warning']]);
  });
  it('evaluation is pure: identical on repeat, and baseline equals the empty plan', () => {
    const plan = makePlan(sc, ok);
    expect(engine.evaluatePlan(city, sc, plan)).toEqual(engine.evaluatePlan(city, sc, plan));
    const base = engine.evaluateBaseline(city, sc);
    expect(base.metrics).toEqual(engine.evaluatePlan(city, sc, makePlan(sc, [])).metrics);
    expect(base.frames).toHaveLength(sc.horizonHours * 4 + 1);
  });
  it('reports crew assignments with plan indices, depart/arrive/done ticks', () => {
    const ev = engine.evaluatePlan(city, sc, makePlan(sc, ok));
    expect(ev.assignments).toEqual([
      { crewId: 'crew-1', actionIndex: 0, kind: 'repair', nodeId: 'sub-01', departTick: 0, arriveTick: 2, doneTick: 6, skipped: false },
      expect.objectContaining({ crewId: 'crew-2', actionIndex: 1, nodeId: 'wtp-01', departTick: 0, skipped: false }),
    ]);
  });
  it('enqueues at planStartTick (no dispatch earlier)', () => {
    const late = fixtureScenario({ initialFailures: ['sub-01'], planStartTick: 8 });
    const ev = engine.evaluatePlan(city, late, makePlan(late, [ok[0]!]));
    expect(ev.assignments[0]!.departTick).toBe(8);
  });
});

describe('comparePlans', () => {
  const base = engine.evaluateBaseline(city, sc);
  const good = engine.evaluatePlan(city, sc, makePlan(sc, [{ kind: 'repair', nodeId: 'sub-01', crewId: 'crew-1' }, { kind: 'repair', nodeId: 'wtp-01', crewId: 'crew-2' }]));
  it('reports deltas (b - a), per-tick served deltas and dominance flags', () => {
    const cmp = engine.comparePlans(base, good);
    expect(cmp.deltas.find((d) => d.key === 'personHoursLost')).toMatchObject({ a: base.metrics.personHoursLost, b: good.metrics.personHoursLost, better: 'b' });
    expect(cmp.deltas.find((d) => d.key === 'costSpent')).toMatchObject({ better: 'a', delta: good.metrics.costSpent });
    expect(cmp.servedDelta).toHaveLength(base.frames.length);
    expect(cmp.servedDelta.every((v) => v >= 0)).toBe(true);
    // the repair plan spends money, so it does not dominate on ALL scalars (costSpent is lower-is-better)
    expect(cmp.aDominates).toBe(false);
    expect(cmp.bDominates).toBe(false);
    expect(engine.comparePlans(good, good)).toMatchObject({ aDominates: false, bDominates: false });
    const cheaper = { ...good, metrics: { ...good.metrics, costSpent: 1 }, planId: 'x' };
    expect(engine.comparePlans(good, cheaper).bDominates).toBe(true);
  });
});
