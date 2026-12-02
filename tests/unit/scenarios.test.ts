/** Engine task 10 + hero acceptance (HANDOFF.md "Coder A"; spec: cascade-engine R7.2). */
import { describe, expect, it } from 'vitest';
import { createCouncil } from '../../src/agents';
import { normalizeScenario, type AgentMessage, type CouncilOutcome, type SimEvent } from '../../src/contracts';
import { HERO_SUBSTATION_ID, PRESETS } from '../../src/scenarios';
import { engine } from '../support/helpers';

const preset = (id: string) => PRESETS.find((p) => p.id === id)!;

describe('scenario presets', () => {
  it('exposes calm, substation_out, telecom_blackout and double_hit with unique URL-safe ids', () => {
    expect(PRESETS.map((p) => p.id)).toEqual(['calm', 'substation_out', 'telecom_blackout', 'double_hit']);
    for (const p of PRESETS) expect(p.id).toMatch(/^[a-z_]+$/);
  });
  it('every preset is normalized and every referenced node exists in its city', () => {
    for (const p of PRESETS) {
      expect(normalizeScenario(p.scenario)).toEqual(p.scenario);
      const city = engine.generateCity(p.scenario.seed, p.scenario.citySize);
      const ids = new Set(city.nodes.map((n) => n.id));
      for (const id of p.scenario.initialFailures) expect(ids.has(id)).toBe(true);
      expect(() => engine.createSim(city, p.scenario)).not.toThrow();
    }
  });
});

describe('substation_out hero', () => {
  const sc = preset('substation_out').scenario;
  const city = engine.generateCity(sc.seed, sc.citySize);
  const base = engine.evaluateBaseline(city, sc);

  it('one substation feeds a pump, a single-fed hospital and >= 3 telecom towers', () => {
    const feeds = (kind: string) => city.nodes.filter((n) => n.kind === kind && n.requires.some((g) => g.resource === 'power' && g.anyOf.includes(HERO_SUBSTATION_ID)));
    expect(feeds('pump_station').length).toBeGreaterThanOrEqual(1);
    expect(feeds('telecom_tower').length).toBeGreaterThanOrEqual(3);
    const hospital = feeds('hospital')[0]!;
    expect(hospital.requires.find((g) => g.resource === 'power')!.anyOf).toEqual([HERO_SUBSTATION_ID]);
  });
  it('tick 0: pump down, hospital on generator, telecom towers on battery', () => {
    const f0 = base.frames[0]!;
    const sub = city.nodes.filter((n) => n.requires.some((g) => g.resource === 'power' && g.anyOf.includes(HERO_SUBSTATION_ID)));
    expect(sub.filter((n) => n.kind === 'pump_station').every((n) => f0.nodes[n.id]!.status === 'down_dependency')).toBe(true);
    expect(sub.filter((n) => n.kind === 'hospital').every((n) => f0.nodes[n.id]!.status === 'on_backup')).toBe(true);
    expect(sub.filter((n) => n.kind === 'telecom_tower').filter((n) => f0.nodes[n.id]!.status === 'on_backup').length).toBeGreaterThanOrEqual(3);
  });
  it('baseline cascades to depth >= 3 and exhausts a hospital or telecom backup within 48 h', () => {
    expect(base.metrics.cascadeDepth).toBeGreaterThanOrEqual(3);
    const events: SimEvent[] = base.frames.flatMap((f) => f.events);
    const kinds = new Map(city.nodes.map((n) => [n.id, n.kind]));
    expect(events.some((e) => e.kind === 'backup_exhausted' && ['hospital', 'telecom_tower'].includes(kinds.get(e.nodeId)!))).toBe(true);
  });

  describe('council on the hero', () => {
    const gen = createCouncil(engine).deliberate({ city, scenario: sc, frame: base.frames[0]! });
    let r = gen.next();
    const msgs: AgentMessage[] = [];
    while (!r.done) {
      msgs.push(r.value);
      r = gen.next();
    }
    const out: CouncilOutcome = r.value;
    const best = out.verifiedPlans.find((p) => p.id === out.review.recommendedPlanId)!;
    it('best verified plan beats baseline personHoursLost by >= 30%', () => {
      const m = out.verdicts[best.id]!.simulated;
      expect(m.personHoursLost).toBeLessThanOrEqual(base.metrics.personHoursLost * 0.7);
    });
    it('at least one heuristic plan is not the pick, and the Reviewer explains the trade-off with numbers', () => {
      const heuristics = out.verifiedPlans.filter((p) => ['greedy_people', 'hospital_first', 'shortest_repair_first'].includes(p.strategy));
      expect(heuristics.some((p) => p.id !== best.id)).toBe(true);
      const text = out.review.rationale.join(' ');
      expect(text).toMatch(/\d/);
      expect(out.review.rationale.some((l) => /saves [\d,]+ /.test(l) && /gives up [\d,]+ /.test(l))).toBe(true);
    });
    it('the debate has a real trade-off: Hospitals first protects ICU better, the pick saves more person-hours', () => {
      const hosp = out.verdicts[out.verifiedPlans.find((p) => p.strategy === 'hospital_first')!.id]!.simulated;
      const pick = out.verdicts[best.id]!.simulated;
      expect(hosp.hospitalIcuHoursLost).toBeLessThan(pick.hospitalIcuHoursLost);
      expect(hosp.personHoursLost).toBeGreaterThan(pick.personHoursLost);
    });
    it('the red-team draft is proposed, genuinely rejected by R7, and never recommended', () => {
      const draft = msgs.find((m) => m.payload.kind === 'plan_proposal' && m.payload.plan.strategy === 'red_team_draft');
      expect(draft).toBeDefined();
      const id = out.rejectedPlanIds[0]!;
      expect(out.rejectedPlanIds).toHaveLength(1);
      expect(id.startsWith('red_team_draft:')).toBe(true);
      expect(out.verdicts[id]!.violations.some((v) => v.rule === 'R7_GENERATORS' && v.severity === 'error')).toBe(true);
      expect(out.review.ranking).not.toContain(id);
      expect(out.review.recommendedPlanId).not.toBe(id);
      expect(msgs.some((m) => m.payload.kind === 'note' && /Rejected "Unconstrained draft \(red team\)" \(R7_GENERATORS\)/.test(m.payload.text))).toBe(true);
    });
    it('follows the message protocol order', () => {
      const kinds = msgs.map((m) => m.kind);
      expect(kinds[0]).toBe('request');
      expect(kinds[1]).toBe('analysis');
      expect(kinds.filter((k) => k === 'plan_proposal')).toHaveLength(6);
      expect(kinds.filter((k) => k === 'verification')).toHaveLength(6);
      expect(kinds.indexOf('review')).toBeGreaterThan(kinds.lastIndexOf('verification'));
      expect(msgs.map((m) => m.id)).toEqual(msgs.map((_, i) => String(i).padStart(4, '0')));
    });
  });
});
