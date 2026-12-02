/** Plan evaluation, static rule checks R1-R10, and comparison (spec: cascade-engine R8, task 8). */
import {
  RULES,
  SCALAR_METRIC_KEYS,
  METRIC_EPSILON,
  stableHash,
  type CityGraph,
  type CrewAssignment,
  type MetricDelta,
  type Plan,
  type PlanAction,
  type PlanComparison,
  type PlanEvaluation,
  type RuleId,
  type RuleViolation,
  type Scenario,
  type SimEvent,
} from '../contracts';
import { getIndex } from './graph';
import { createSimulation } from './simulation';

function violation(rule: RuleId, actionIndex: number | null, nodeId: string | null, message: string): RuleViolation {
  return { rule, severity: RULES[rule].severity, actionIndex, nodeId, message };
}

/** Static checks R1-R9 (they need only city, scenario and the plan). */
export function staticViolations(city: CityGraph, scenario: Scenario, plan: Plan): RuleViolation[] {
  const ix = getIndex(city);
  const out: RuleViolation[] = [];
  const crews = new Map(scenario.crews.map((c) => [c.id, c.skill]));
  const damaged = new Set(scenario.initialFailures);
  const repaired = new Set<string>();
  const deployed = new Set<string>();
  let cost = 0;
  let deploys = 0;
  let refuels = 0;
  plan.actions.forEach((a, i) => {
    const idx = ix.idToIndex.get(a.nodeId);
    if (idx === undefined) {
      out.push(violation('R1_KNOWN_NODES', i, a.nodeId, `action ${i} targets unknown node ${a.nodeId}`));
      return;
    }
    const node = ix.nodes[idx]!;
    const skill = crews.get(a.crewId);
    if (skill === undefined) out.push(violation('R2_KNOWN_CREWS', i, a.nodeId, `action ${i} uses unknown crew ${a.crewId}`));
    if (a.kind === 'repair') {
      if (skill !== undefined && node.repair.skill !== 'general' && skill !== node.repair.skill) {
        out.push(violation('R3_CREW_SKILL', i, a.nodeId, `crew ${a.crewId} (${skill}) cannot repair ${a.nodeId} (needs ${node.repair.skill})`));
      }
      if (repaired.has(a.nodeId)) out.push(violation('R4_NO_DUPLICATE_REPAIR', i, a.nodeId, `${a.nodeId} is repaired more than once`));
      else cost += node.repair.cost;
      repaired.add(a.nodeId);
      if (!damaged.has(a.nodeId)) out.push(violation('R5_REPAIR_TARGET_DAMAGED', i, a.nodeId, `${a.nodeId} is not damaged in this scenario`));
    } else if (a.kind === 'deploy_generator') {
      deploys++;
      deployed.add(a.nodeId);
    } else {
      refuels++;
      if (!node.backups.some((b) => b.kind === 'generator') && !deployed.has(a.nodeId)) {
        out.push(violation('R9_REFUEL_HAS_GENERATOR', i, a.nodeId, `${a.nodeId} has no generator to refuel`));
      }
    }
  });
  if (cost > scenario.resources.budget) out.push(violation('R6_BUDGET', null, null, `repair cost ${cost} exceeds budget ${scenario.resources.budget}`));
  if (deploys > scenario.resources.mobileGenerators) out.push(violation('R7_GENERATORS', null, null, `${deploys} generator deployments exceed stock ${scenario.resources.mobileGenerators}`));
  if (refuels > scenario.resources.fuelUnits) out.push(violation('R8_FUEL', null, null, `${refuels} refuels exceed fuel stock ${scenario.resources.fuelUnits}`));
  return out;
}

export function evaluatePlan(city: CityGraph, scenario: Scenario, plan: Plan): PlanEvaluation {
  const violations = staticViolations(city, scenario, plan);
  const sim = createSimulation(city, scenario, { snapshots: false });
  const start = Math.max(0, scenario.planStartTick);
  if (start > 0) sim.run(start - 1);
  const receipts = sim.applyPlan(plan.actions);
  sim.runToEnd();
  const frames = sim.getFrames();

  // Per-crew list of accepted action indices, in plan order, to map dispatches back to plan indices.
  const accepted = new Map<string, number[]>();
  const assignments: CrewAssignment[] = [];
  plan.actions.forEach((a, i) => {
    const r = receipts[i]!;
    if (r.accepted) {
      const list = accepted.get(a.crewId) ?? [];
      list.push(i);
      accepted.set(a.crewId, list);
    } else {
      assignments.push({ crewId: a.crewId, actionIndex: i, kind: a.kind, nodeId: a.nodeId, departTick: start, arriveTick: start, doneTick: null, skipped: true });
      const known = violations.some((v) => v.actionIndex === i && (v.rule === 'R1_KNOWN_NODES' || v.rule === 'R2_KNOWN_CREWS' || v.rule === 'R3_CREW_SKILL'));
      if (!known) violations.push(violation('R10_NO_SKIPPED_ACTIONS', i, a.nodeId, `action ${i} was not executed: ${r.reason ?? 'rejected'}`));
    }
  });
  const open = new Map<string, number>(); // crew -> index into assignments
  const cursor = new Map<string, number>();
  const events: SimEvent[] = frames.flatMap((f) => f.events);
  for (const e of events) {
    if (e.kind === 'crew_dispatched') {
      const k = cursor.get(e.crewId) ?? 0;
      cursor.set(e.crewId, k + 1);
      const actionIndex = accepted.get(e.crewId)?.[k];
      if (actionIndex === undefined) continue;
      open.set(e.crewId, assignments.length);
      assignments.push({ crewId: e.crewId, actionIndex, kind: e.action, nodeId: e.nodeId, departTick: e.tick, arriveTick: e.arriveTick, doneTick: null, skipped: false });
    } else if (e.kind === 'repair_completed' || e.kind === 'refueled' || e.kind === 'generator_deployed') {
      const at = open.get(e.crewId);
      if (at !== undefined) assignments[at] = { ...assignments[at]!, doneTick: e.tick };
      open.delete(e.crewId);
    } else if (e.kind === 'action_skipped') {
      const at = open.get(e.crewId);
      if (at !== undefined) {
        const a = assignments[at]!;
        assignments[at] = { ...a, skipped: true };
        violations.push(violation('R10_NO_SKIPPED_ACTIONS', a.actionIndex, e.nodeId, `action ${a.actionIndex} skipped at tick ${e.tick}: ${e.reason}`));
      }
      open.delete(e.crewId);
    }
  }
  assignments.sort((a, b) => a.actionIndex - b.actionIndex);
  return { planId: plan.id, metrics: sim.getMetrics(), frames, assignments, violations };
}

export function baselinePlan(scenario: Scenario): Plan {
  return {
    id: `baseline_no_action:${scenario.seed}:${stableHash([])}`,
    strategy: 'baseline_no_action',
    title: 'Do nothing (baseline)',
    rationale: 'No crews are dispatched; shows how far the cascade runs on its own.',
    actions: [] as readonly PlanAction[],
    claimed: null,
  };
}

export function evaluateBaseline(city: CityGraph, scenario: Scenario): PlanEvaluation {
  return evaluatePlan(city, scenario, baselinePlan(scenario));
}

const near = (x: number, y: number): boolean => Math.abs(x - y) <= METRIC_EPSILON * Math.max(1, Math.abs(x), Math.abs(y));

export function comparePlans(a: PlanEvaluation, b: PlanEvaluation): PlanComparison {
  const deltas: MetricDelta[] = SCALAR_METRIC_KEYS.map((key) => {
    const av = a.metrics[key];
    const bv = b.metrics[key];
    return { key, a: av, b: bv, delta: bv - av, better: near(av, bv) ? 'tie' : av < bv ? 'a' : 'b' };
  });
  const servedDelta = b.metrics.peopleServedOverTime.map((v, t) => v - (a.metrics.peopleServedOverTime[t] ?? 0));
  const aNoWorse = deltas.every((d) => d.better !== 'b');
  const bNoWorse = deltas.every((d) => d.better !== 'a');
  return {
    a: a.planId,
    b: b.planId,
    deltas,
    servedDelta,
    aDominates: aNoWorse && deltas.some((d) => d.better === 'a'),
    bDominates: bNoWorse && deltas.some((d) => d.better === 'b'),
  };
}
