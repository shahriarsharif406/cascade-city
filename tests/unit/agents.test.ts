/** Agent tasks 1-6, 8: analyst ordering, planner constraints, reviewer, council messages, narration (spec: agent-planner). */
import { describe, expect, it } from 'vitest';
import { analyze } from '../../src/agents/analyst';
import { createPlanner } from '../../src/agents/planner';
import { review } from '../../src/agents/reviewer';
import { createByoNarration, createCouncil, nullNarration } from '../../src/agents';
import { PLAN_STRATEGIES, type Plan, type PlanVerdict, type SimMetrics } from '../../src/contracts';
import { PRESETS } from '../../src/scenarios';
import { fixtureCity, fixtureScenario } from '../support/fixtures';
import { deliberateAll } from '../support/council';
import { engine } from '../support/helpers';

const hero = PRESETS.find((p) => p.id === 'substation_out')!.scenario;
const heroCity = engine.generateCity(hero.seed, hero.citySize);

describe('analyst', () => {
  const frame = engine.evaluateBaseline(heroCity, hero).frames[0]!;
  const report = analyze(engine, { city: heroCity, scenario: hero, frame });
  it('lists damaged, dependency-down and on-backup nodes for the frame', () => {
    expect(report.damaged).toEqual(['sub-04']);
    expect(report.downByDependency.length).toBeGreaterThan(0);
    expect(report.onBackup).toContain('hsp-01');
    expect(report.tick).toBe(0);
  });
  it('ranks at most 8 critical nodes by people at risk desc, then id asc', () => {
    expect(report.critical.length).toBeLessThanOrEqual(8);
    for (let i = 1; i < report.critical.length; i++) {
      const a = report.critical[i - 1]!;
      const b = report.critical[i]!;
      expect(a.peopleAtRisk > b.peopleAtRisk || (a.peopleAtRisk === b.peopleAtRisk && a.nodeId < b.nodeId)).toBe(true);
    }
    expect(report.critical[0]!.nodeId).toBe('sub-04');
  });
  it('reports hours of backup left on backed-up nodes and 2-4 plain findings', () => {
    const hospital = report.critical.find((c) => c.nodeId === 'hsp-01');
    if (hospital) expect(hospital.hoursOfBackupLeft).toBeGreaterThan(0);
    const onBackupCritical = report.critical.filter((c) => report.onBackup.includes(c.nodeId));
    for (const c of onBackupCritical) expect(c.hoursOfBackupLeft).not.toBeNull();
    expect(report.findings.length).toBeGreaterThanOrEqual(2);
    expect(report.findings.length).toBeLessThanOrEqual(4);
    expect(report.baseline.personHoursLost).toBeGreaterThan(0);
  });
  it('a calm city yields a calm report', () => {
    const calm = fixtureScenario();
    const r = analyze(engine, { city: fixtureCity(), scenario: calm, frame: engine.evaluateBaseline(fixtureCity(), calm).frames[0]! });
    expect(r.critical).toEqual([]);
    expect(r.findings).toHaveLength(2);
  });
});

describe('planner constraints', () => {
  const city = fixtureCity();
  it('respects budget, skills and stock when constructing plans', () => {
    const sc = fixtureScenario({ initialFailures: ['sub-01', 'wtp-01', 'dst-01'], resources: { budget: 150, mobileGenerators: 0, fuelUnits: 0 } });
    const planner = createPlanner(engine, city, sc);
    for (const s of PLAN_STRATEGIES) {
      const plan = planner.propose(s);
      expect(engine.evaluatePlan(city, sc, plan).violations.filter((v) => v.severity === 'error')).toEqual([]);
      const cost = plan.actions.reduce((t, a) => t + city.nodes.find((n) => n.id === a.nodeId)!.repair.cost, 0);
      expect(cost).toBeLessThanOrEqual(150);
      expect(plan.id).toMatch(new RegExp(`^${s}:${sc.seed}:`));
      expect(plan.claimed).not.toBeNull();
    }
  });
  it('strategies differ in order: greedy_people repairs the bigger downstream first, shortest_repair_first the quickest', () => {
    const sc = fixtureScenario({ initialFailures: ['sub-01', 'trf-01'], crews: [{ id: 'crew-1', skill: 'electrical' }] });
    const planner = createPlanner(engine, city, sc);
    expect(planner.propose('greedy_people').actions.map((a) => a.nodeId)).toEqual(['sub-01', 'trf-01']);
    expect(planner.propose('shortest_repair_first').actions.map((a) => a.nodeId)).toEqual(['trf-01', 'sub-01']);
    expect(planner.propose('baseline_no_action').actions).toEqual([]);
  });
});

describe('reviewer', () => {
  const m = (over: Partial<SimMetrics>): SimMetrics => ({ totalPopulation: 100, peopleServedOverTime: [100], personHoursLost: 100, hospitalIcuHoursLost: 10, outageHours: 10, cascadeDepth: 1, nodesDownPeak: 1, backupsExhausted: 0, fullRestoreHours: 0, costSpent: 10, ...over });
  const entry = (id: string, strategy: Plan['strategy'], metrics: SimMetrics) => {
    const plan: Plan = { id, strategy, title: strategy, rationale: '', actions: [], claimed: metrics };
    const verdict: PlanVerdict = { planId: id, status: 'verified', checkedRules: [], violations: [], simulated: metrics, claimed: metrics, claimMatches: true, evaluatedTicks: 1 };
    return { plan, verdict };
  };
  it('ranks by objective, ties by plan id, and explains a trade-off in numbers', () => {
    const a = entry('a:1:x', 'greedy_people', m({ personHoursLost: 1000, hospitalIcuHoursLost: 50 }));
    const b = entry('b:1:x', 'hospital_first', m({ personHoursLost: 1500, hospitalIcuHoursLost: 5 }));
    const c = entry('c:1:x', 'baseline_no_action', m({ personHoursLost: 5000, hospitalIcuHoursLost: 90, costSpent: 0 }));
    const r = review(engine, [c, b, a], []);
    expect(r.ranking).toEqual(['b:1:x', 'a:1:x', 'c:1:x']); // 1500+200+50 < 1000+2000+50
    expect(r.recommendedPlanId).toBe('b:1:x');
    expect(r.paretoFront).toEqual(['b:1:x', 'a:1:x', 'c:1:x']); // baseline is cheapest => non-dominated
    expect(r.rationale.join(' ')).toMatch(/saves 45 bed-h.*gives up 500 person-h/);
  });
  it('never recommends a dominated plan and handles an empty list', () => {
    const good = entry('g:1:x', 'greedy_people', m({ personHoursLost: 10 }));
    const dup = entry('a:1:x', 'hospital_first', m({ personHoursLost: 10, costSpent: 20 })); // dominated by good, same objective, smaller id
    expect(review(engine, [dup, good], []).recommendedPlanId).toBe('g:1:x');
    expect(review(engine, [], []).recommendedPlanId).toBeNull();
  });
});

describe('council', () => {
  const run = deliberateAll({ city: heroCity, scenario: hero });
  it('emits notes with node refs and an analysis first', () => {
    const notes = run.messages.filter((m) => m.kind === 'note');
    expect(notes.length).toBeGreaterThanOrEqual(3);
    expect(notes.some((n) => n.payload.kind === 'note' && n.payload.refs.length > 0)).toBe(true);
    expect(run.messages[0]!.from).toBe('system');
    expect(run.outcome.messages).toEqual(run.messages);
  });
  it('honours a strategies filter (balanced_search still seeds from the heuristics internally)', () => {
    const frame = engine.evaluateBaseline(heroCity, hero).frames[0]!;
    const gen = createCouncil(engine).deliberate({ city: heroCity, scenario: hero, frame, strategies: ['baseline_no_action', 'balanced_search'] });
    let r = gen.next();
    while (!r.done) r = gen.next();
    expect(r.value.verifiedPlans.map((p) => p.strategy).sort()).toEqual(['balanced_search', 'baseline_no_action']);
    expect(run.outcome.verifiedPlans).toHaveLength(5);
  });
});

describe('narration', () => {
  it('default provider is disabled and returns null without network', async () => {
    expect(nullNarration.enabled).toBe(false);
    expect(await nullNarration.narrate({ id: '0000', from: 'system', to: 'all', kind: 'request', payload: { kind: 'request', text: 'x' }, ts: 0, tick: 0 })).toBeNull();
  });
  it('BYO provider only rephrases text when enabled', async () => {
    const msg = { id: '0001', from: 'analyst', to: 'all', kind: 'note', payload: { kind: 'note', text: 'hello 5', refs: [] }, ts: 1, tick: 0 } as const;
    let calls = 0;
    const off = createByoNarration(async () => { calls++; return 'x'; }, false);
    expect(await off.narrate(msg)).toBeNull();
    expect(calls).toBe(0);
    const on = createByoNarration(async (p) => { calls++; return p; }, true);
    expect(await on.narrate(msg)).toContain('hello 5');
  });
});
