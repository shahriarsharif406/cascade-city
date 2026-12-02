/** Engine tasks 4-7: exact tick-algorithm semantics on the fixture (spec: cascade-engine R2-R6; contracts/sim.ts). */
import { describe, expect, it } from 'vitest';
import type { SimEvent, TickFrame } from '../../src/contracts';
import { createSimulation } from '../../src/engine/simulation';
import { fixtureCity, fixtureScenario } from '../support/fixtures';

const city = fixtureCity();
const evs = (frames: readonly TickFrame[], kind: SimEvent['kind']): SimEvent[] => frames.flatMap((f) => f.events).filter((e) => e.kind === kind);
const run = (over: Parameters<typeof fixtureScenario>[0], actions: Parameters<ReturnType<typeof createSimulation>['applyPlan']>[0] = []) => {
  const sim = createSimulation(city, fixtureScenario(over), { snapshots: true });
  sim.applyPlan(actions);
  sim.runToEnd();
  return sim;
};

describe('tick algorithm: statuses and backups', () => {
  const sim = run({ initialFailures: ['sub-01'], planStartTick: 40 });
  const f = sim.getFrames();
  it('tick 0 propagates through the topological order in one tick', () => {
    const n = f[0]!.nodes;
    expect(n['sub-01']).toMatchObject({ status: 'failed', cascadeDepth: 0 });
    expect(n['trf-01']!.status).toBe('on_backup');
    expect(n['wtp-01']).toMatchObject({ status: 'down_dependency', cascadeDepth: 1 });
    expect(n['wtr-01']!.status).toBe('on_backup'); // reservoir covers the lost water
    expect(n['dst-01']).toMatchObject({ status: 'down_dependency', cascadeDepth: 1 });
    expect(n['hsp-01']!.status).toBe('on_backup'); // generator covers power, water still flows
    expect(f[0]!.peopleServed).toBe(0);
  });
  it('drains by TICK_HOURS and emits backup_exhausted exactly once at the last powered tick', () => {
    const ex = evs(f, 'backup_exhausted');
    expect(ex.map((e) => [e.nodeId, e.tick])).toEqual([['trf-01', 1], ['hsp-01', 3], ['wtr-01', 7]]);
    expect(f[1]!.nodes['trf-01']!.status).toBe('on_backup');
    expect(f[2]!.nodes['trf-01']!.status).toBe('down_dependency');
    expect(f[4]!.nodes['hsp-01']).toMatchObject({ status: 'down_dependency', cascadeDepth: 1 });
  });
  it('cascade depth grows when a reservoir runs dry', () => {
    expect(f[8]!.nodes['wtr-01']).toMatchObject({ status: 'down_dependency', cascadeDepth: 2 });
    expect(evs(f, 'cascade_failure').find((e) => e.nodeId === 'wtr-01')).toMatchObject({ cause: 'wtp-01', resource: 'water', depth: 2 });
  });
  it('road is a soft resource: a dark road never changes status', () => {
    const s2 = run({ initialFailures: ['trf-01'], planStartTick: 40 });
    for (const fr of s2.getFrames()) expect(fr.nodes['dst-01']!.status).toBe('operational');
    expect(s2.getMetrics().personHoursLost).toBe(0);
  });
  it('metrics follow the contract definitions', () => {
    const m = sim.getMetrics();
    expect(m.totalPopulation).toBe(1000);
    expect(m.personHoursLost).toBe(1000 * 49 * 0.25);
    expect(m.backupsExhausted).toBe(3);
    expect(m.cascadeDepth).toBe(2);
    expect(m.fullRestoreHours).toBeNull();
    expect(m.costSpent).toBe(0);
  });
});

describe('tick algorithm: crews', () => {
  it('dispatch -> arrival (cost charged) -> completion -> restoration, with exact ticks', () => {
    const sim = run({ initialFailures: ['sub-01'] }, [{ kind: 'repair', nodeId: 'sub-01', crewId: 'crew-1' }]);
    const f = sim.getFrames();
    const e = f.flatMap((x) => x.events);
    expect(e.find((x) => x.kind === 'crew_dispatched')).toMatchObject({ tick: 0, arriveTick: 2, crewId: 'crew-1' });
    expect(e.find((x) => x.kind === 'repair_started')).toMatchObject({ tick: 2, doneTick: 6, cost: 100 });
    expect(e.find((x) => x.kind === 'repair_completed')).toMatchObject({ tick: 6, nodeId: 'sub-01' });
    expect(f[5]!.nodes['sub-01']).toMatchObject({ status: 'failed' });
    expect(f[4]!.nodes['sub-01']!.repairProgress).toBeCloseTo(0.5);
    expect(f[6]!.nodes['sub-01']!.status).toBe('operational');
    expect(f[6]!.nodes['dst-01']!.status).toBe('operational');
    expect(sim.getMetrics().costSpent).toBe(100);
    expect(f[2]!.crews[0]).toMatchObject({ phase: 'work', targetNodeId: 'sub-01' });
  });
  it('does not dispatch before planStartTick', () => {
    const sim = run({ initialFailures: ['sub-01'], planStartTick: 5 }, [{ kind: 'repair', nodeId: 'sub-01', crewId: 'crew-1' }]);
    expect(evs(sim.getFrames(), 'crew_dispatched')[0]!.tick).toBe(5);
  });
  it('dark road doubles travel time (judged on frame t-1)', () => {
    const lit = run({ initialFailures: ['dst-01'], planStartTick: 1 }, [{ kind: 'repair', nodeId: 'dst-01', crewId: 'crew-1' }]);
    expect(evs(lit.getFrames(), 'crew_dispatched')[0]).toMatchObject({ tick: 1, arriveTick: 1 + 2 });
    const dark = run({ initialFailures: ['dst-01', 'trf-01'], planStartTick: 1 }, [{ kind: 'repair', nodeId: 'dst-01', crewId: 'crew-1' }]);
    expect(evs(dark.getFrames(), 'crew_dispatched')[0]).toMatchObject({ tick: 1, arriveTick: 1 + 4 });
  });
  it('emits action_skipped for undamaged targets and for insufficient budget', () => {
    const a = run({ initialFailures: [] }, [{ kind: 'repair', nodeId: 'wtp-01', crewId: 'crew-2' }]);
    expect(evs(a.getFrames(), 'action_skipped')[0]).toMatchObject({ reason: 'target is not damaged' });
    const b = run({ initialFailures: ['sub-01'], resources: { budget: 10, mobileGenerators: 0, fuelUnits: 0 } }, [{ kind: 'repair', nodeId: 'sub-01', crewId: 'crew-1' }]);
    expect(evs(b.getFrames(), 'action_skipped')[0]).toMatchObject({ reason: 'insufficient budget' });
    expect(b.getMetrics().costSpent).toBe(0);
  });
  it('rejects unknown nodes, unknown crews and wrong-skill repairs immediately', () => {
    const sim = createSimulation(city, fixtureScenario(), { snapshots: false });
    expect(sim.applyAction({ kind: 'repair', nodeId: 'zzz-01', crewId: 'crew-1' }).accepted).toBe(false);
    expect(sim.applyAction({ kind: 'repair', nodeId: 'sub-01', crewId: 'crew-9' }).accepted).toBe(false);
    expect(sim.applyAction({ kind: 'repair', nodeId: 'sub-01', crewId: 'crew-2' }).accepted).toBe(false); // water crew, electrical node
    expect(sim.applyAction({ kind: 'repair', nodeId: 'dst-01', crewId: 'crew-2' }).accepted).toBe(true); // general nodes open to all
    expect(sim.getLog()).toHaveLength(1);
  });
  it('deploy_generator revives a hospital whose generator ran dry; refuel resets generators', () => {
    const dep = run({ initialFailures: ['sub-01'], planStartTick: 40 - 40 }, [{ kind: 'deploy_generator', nodeId: 'hsp-01', crewId: 'crew-1' }]);
    const f = dep.getFrames();
    expect(f[4]!.nodes['hsp-01']!.status).toBe('down_dependency');
    expect(evs(f, 'generator_deployed')[0]).toMatchObject({ tick: 5, nodeId: 'hsp-01' });
    expect(f[5]!.nodes['hsp-01']!.status).toBe('on_backup');
    expect(dep.getState().nodes['hsp-01']!.backups.map((b) => b.source)).toEqual(['built_in', 'built_in', 'mobile']);
    const ref = run({ initialFailures: ['sub-01'] }, [{ kind: 'refuel', nodeId: 'hsp-01', crewId: 'crew-1' }]);
    expect(evs(ref.getFrames(), 'refueled')[0]).toMatchObject({ tick: 3 });
    expect(evs(ref.getFrames(), 'backup_exhausted').filter((e) => e.nodeId === 'hsp-01').map((e) => e.tick)).toEqual([6]);
    expect(ref.getState().ledger.fuelUnitsRemaining).toBe(0);
  });
});

describe('snapshots and replay', () => {
  it('restore(snapshotAt(t)) reproduces the continuation exactly', () => {
    const sc = fixtureScenario({ initialFailures: ['sub-01'] });
    const plan = [{ kind: 'repair' as const, nodeId: 'sub-01', crewId: 'crew-1' }];
    const full = createSimulation(city, sc, { snapshots: true });
    full.applyPlan(plan);
    full.runToEnd();
    const other = createSimulation(city, sc, { snapshots: true });
    other.applyPlan(plan);
    other.run(10);
    const snap = JSON.parse(JSON.stringify(other.snapshotAt(3)));
    other.restore(snap);
    expect(other.getFrames()).toHaveLength(4);
    other.runToEnd();
    expect(other.getFrames()).toEqual(full.getFrames());
    expect(other.getMetrics()).toEqual(full.getMetrics());
  });
  it('restores a foreign snapshot by replaying its log', () => {
    const sc = fixtureScenario({ initialFailures: ['sub-01'] });
    const a = createSimulation(city, sc, { snapshots: true });
    a.applyPlan([{ kind: 'repair', nodeId: 'sub-01', crewId: 'crew-1' }]);
    a.run(8);
    const snap = JSON.parse(JSON.stringify(a.snapshotAt(8)));
    const b = createSimulation(city, sc, { snapshots: true });
    b.restore(snap);
    expect(b.getFrames()).toEqual(a.getFrames());
    b.runToEnd();
    a.runToEnd();
    expect(b.getFrames()).toEqual(a.getFrames());
  });
  it('step past the horizon is a done no-op; unknown ids throw', () => {
    const sim = run({ horizonHours: 6 });
    expect(sim.step().done).toBe(true);
    expect(sim.getFrames()).toHaveLength(25);
    expect(() => createSimulation(city, fixtureScenario({ initialFailures: ['xxx-99'] }), { snapshots: false })).toThrow('unknown node id: xxx-99');
  });
});
