/**
 * Planner (spec: agent-planner R2). Heuristic strategies plus a bounded beam search.
 * Every proposal carries `claimed` metrics taken from the engine's own evaluatePlan (R2.4).
 */
import {
  STRATEGY_LABELS,
  stableHash,
  type CityGraph,
  type CityNode,
  type EngineAPI,
  type NodeId,
  type Plan,
  type PlanAction,
  type PlanEvaluation,
  type PlanStrategyId,
  type Scenario,
} from '../contracts';
import { nodeMap, objective, Scheduler } from './common';

export const MAX_SEARCH_EVALUATIONS = 120;
export const BEAM_WIDTH = 4;

/**
 * Local adapter for CC-1 (contract PlanStrategyId has no such member): an intentionally UNCONSTRAINED draft that the
 * Verifier must reject for real (it needs one more mobile generator than the stock and ignores crew skills).
 */
export const RED_TEAM_STRATEGY: PlanStrategyId = 'red_team_draft';
export const RED_TEAM_TITLE = 'Unconstrained draft (red team)';

interface BeamState {
  readonly actions: readonly PlanAction[];
  readonly sched: Scheduler;
  readonly budget: number;
  readonly gens: number;
  readonly fuel: number;
  readonly repaired: ReadonlySet<NodeId>;
  readonly evaluation: PlanEvaluation;
  readonly obj: number;
}

export interface Planner {
  propose(strategy: PlanStrategyId): Plan;
  /** Number of engine evaluations performed so far (cache misses). */
  evaluationsUsed(): number;
}

export function createPlanner(engine: EngineAPI, city: CityGraph, scenario: Scenario): Planner {
  const nodes = nodeMap(city);
  const cache = new Map<string, PlanEvaluation>();
  let evals = 0;

  const evaluate = (actions: readonly PlanAction[]): PlanEvaluation => {
    const key = JSON.stringify(actions);
    const hit = cache.get(key);
    if (hit) return hit;
    evals++;
    const ev = engine.evaluatePlan(city, scenario, { id: 'draft', strategy: 'balanced_search', title: 'draft', rationale: '', actions, claimed: null });
    cache.set(key, ev);
    return ev;
  };

  const damaged: CityNode[] = scenario.initialFailures.map((id) => nodes.get(id)).filter((n): n is CityNode => n !== undefined);
  const peopleBelow = new Map<NodeId, number>();
  const icuBelow = new Map<NodeId, number>();
  for (const n of damaged) {
    let people = 0;
    let icu = 0;
    for (const id of engine.downstreamOf(city, n.id)) {
      const d = nodes.get(id);
      if (d) {
        people += d.population;
        icu += d.icuBeds;
      }
    }
    peopleBelow.set(n.id, people);
    icuBelow.set(n.id, icu);
  }
  const people = (n: CityNode): number => peopleBelow.get(n.id) ?? 0;
  const icu = (n: CityNode): number => icuBelow.get(n.id) ?? 0;

  /** Assign repairs in the given order with earliest-finish crews, respecting budget and skills. */
  function schedule(order: readonly CityNode[]): { actions: PlanAction[]; sched: Scheduler; budget: number } {
    let sched = Scheduler.create(city, scenario);
    let budget = scenario.resources.budget;
    const actions: PlanAction[] = [];
    for (const n of order) {
      if (n.repair.cost > budget) continue;
      const a = sched.assign('repair', n);
      if (!a) continue;
      actions.push(a.action);
      sched = a.next;
      budget -= n.repair.cost;
    }
    return { actions, sched, budget };
  }

  const byPeople = (a: CityNode, b: CityNode): number => people(b) - people(a) || (a.id < b.id ? -1 : 1);

  function greedyActions(): PlanAction[] {
    return schedule([...damaged].sort(byPeople)).actions;
  }

  function shortestActions(): PlanAction[] {
    return schedule([...damaged].sort((a, b) => a.repair.ticks - b.repair.ticks || byPeople(a, b))).actions;
  }

  function hospitalActions(): PlanAction[] {
    const order = [...damaged].sort((a, b) => icu(b) - icu(a) || byPeople(a, b));
    const base = schedule(order);
    const ev = evaluate(base.actions);
    const exhausted = new Set<NodeId>();
    for (const f of ev.frames) for (const e of f.events) if (e.kind === 'backup_exhausted' && e.backup === 'generator' && nodes.get(e.nodeId)?.kind === 'hospital') exhausted.add(e.nodeId);
    const targets = [...exhausted].map((id) => nodes.get(id)!).sort((a, b) => b.icuBeds - a.icuBeds || (a.id < b.id ? -1 : 1));
    const actions = [...base.actions];
    let sched = base.sched;
    let gens = scenario.resources.mobileGenerators;
    for (const h of targets) {
      if (gens <= 0) break;
      const a = sched.assign('deploy_generator', h);
      if (!a) break;
      actions.push(a.action);
      sched = a.next;
      gens--;
    }
    return actions;
  }

  function makeState(actions: readonly PlanAction[]): BeamState {
    const ev = evaluate(actions);
    let sched = Scheduler.create(city, scenario);
    sched = sched.advance(actions, nodes);
    let budget = scenario.resources.budget;
    let gens = scenario.resources.mobileGenerators;
    let fuel = scenario.resources.fuelUnits;
    const repaired = new Set<NodeId>();
    for (const a of actions) {
      if (a.kind === 'repair') {
        budget -= nodes.get(a.nodeId)?.repair.cost ?? 0;
        repaired.add(a.nodeId);
      } else if (a.kind === 'deploy_generator') gens--;
      else fuel--;
    }
    return { actions, sched, budget, gens, fuel, repaired, evaluation: ev, obj: objective(ev.metrics) };
  }

  /** Candidate next actions for a beam state, deterministic order. */
  function expand(s: BeamState): PlanAction[][] {
    const out: PlanAction[][] = [];
    const remaining = damaged.filter((n) => !s.repaired.has(n.id) && n.repair.cost <= s.budget).sort(byPeople).slice(0, 4);
    for (const n of remaining) {
      const a = s.sched.assign('repair', n);
      if (a) out.push([...s.actions, a.action]);
    }
    if (s.gens > 0 || s.fuel > 0) {
      const planStart = scenario.planStartTick;
      const frames = s.evaluation.frames;
      const downTicks = new Map<NodeId, number>();
      const exhaustedGen = new Set<NodeId>();
      for (let t = planStart; t < frames.length; t++) {
        const f = frames[t]!;
        for (const e of f.events) if (e.kind === 'backup_exhausted' && e.backup === 'generator') exhaustedGen.add(e.nodeId);
        for (const n of city.nodes) {
          if (n.kind !== 'district' && n.kind !== 'hospital') continue;
          const st = f.nodes[n.id]!.status;
          if (st === 'down_dependency') downTicks.set(n.id, (downTicks.get(n.id) ?? 0) + 1);
        }
      }
      const deployed = new Set(s.actions.filter((a) => a.kind === 'deploy_generator').map((a) => a.nodeId));
      const ranked = [...downTicks.entries()]
        .map(([id, ticks]) => ({ node: nodes.get(id)!, score: ticks * (nodes.get(id)!.population + 40 * nodes.get(id)!.icuBeds) }))
        .filter((x) => !deployed.has(x.node.id))
        .sort((a, b) => b.score - a.score || (a.node.id < b.node.id ? -1 : 1))
        .slice(0, 3);
      if (s.gens > 0) {
        for (const r of ranked) {
          const a = s.sched.assign('deploy_generator', r.node);
          if (a) out.push([...s.actions, a.action]);
        }
      } else if (s.fuel > 0) {
        for (const id of [...exhaustedGen].sort().slice(0, 2)) {
          const a = s.sched.assign('refuel', nodes.get(id)!);
          if (a) out.push([...s.actions, a.action]);
        }
      }
    }
    return out;
  }

  function balancedActions(): { actions: PlanAction[]; seed: string; explored: number } {
    const seeds: { name: string; actions: PlanAction[] }[] = [
      { name: 'greedy_people', actions: greedyActions() },
      { name: 'hospital_first', actions: hospitalActions() },
      { name: 'shortest_repair_first', actions: shortestActions() },
    ];
    const startEvals = evals;
    const seen = new Set<string>();
    let beam: BeamState[] = [];
    let best: BeamState | null = null;
    let bestSeed = seeds[0]!.name;
    const consider = (s: BeamState, seedName: string | null): void => {
      if (best === null || s.obj < best.obj - 1e-9 || (Math.abs(s.obj - best.obj) <= 1e-9 && s.actions.length < best.actions.length)) {
        best = s;
        if (seedName) bestSeed = seedName;
      }
    };
    for (const sd of [...seeds, { name: 'empty', actions: [] as PlanAction[] }]) {
      const key = JSON.stringify(sd.actions);
      if (seen.has(key)) continue;
      seen.add(key);
      const st = makeState(sd.actions);
      if (sd.name !== 'empty') consider(st, sd.name);
      beam.push(st);
    }
    while (beam.length > 0 && evals < MAX_SEARCH_EVALUATIONS) {
      const children: BeamState[] = [];
      for (const s of beam) {
        for (const cand of expand(s)) {
          const key = JSON.stringify(cand);
          if (seen.has(key)) continue;
          if (evals >= MAX_SEARCH_EVALUATIONS) break;
          seen.add(key);
          const c = makeState(cand);
          consider(c, null);
          children.push(c);
        }
      }
      children.sort((a, b) => a.obj - b.obj || a.actions.length - b.actions.length);
      beam = children.slice(0, BEAM_WIDTH);
    }
    const chosen = best as BeamState | null;
    return { actions: [...(chosen?.actions ?? [])], seed: bestSeed, explored: evals - startEvals };
  }

  const describe = (actions: readonly PlanAction[]): string => {
    const repairs = actions.filter((a) => a.kind === 'repair').map((a) => nodes.get(a.nodeId)?.name ?? a.nodeId);
    const extra = actions.filter((a) => a.kind !== 'repair').length;
    return `${repairs.length} repair${repairs.length === 1 ? '' : 's'}${extra ? ` + ${extra} generator/fuel job${extra === 1 ? '' : 's'}` : ''}`;
  };

  function redTeamActions(): PlanAction[] {
    const crews = scenario.crews;
    if (crews.length === 0) return [];
    const actions: PlanAction[] = [...damaged].sort(byPeople).map((n, i) => ({ kind: 'repair' as const, nodeId: n.id, crewId: crews[i % crews.length]!.id }));
    const targets = [...city.nodes.filter((n) => n.kind === 'hospital'), ...city.nodes.filter((n) => n.kind === 'district').sort((a, b) => b.population - a.population || (a.id < b.id ? -1 : 1))];
    for (const t of targets.slice(0, scenario.resources.mobileGenerators + 1)) actions.push({ kind: 'deploy_generator', nodeId: t.id, crewId: crews[0]!.id });
    return actions;
  }

  function propose(strategy: PlanStrategyId): Plan {
    if (strategy === RED_TEAM_STRATEGY) {
      const actions = redTeamActions();
      return {
        id: `${strategy}:${scenario.seed}:${stableHash(actions)}`,
        strategy,
        title: RED_TEAM_TITLE,
        rationale: 'Red-team draft: repairs everything with any crew and deploys one more mobile generator than is in stock, to show the Verifier catching an infeasible plan.',
        actions,
        claimed: evaluate(actions).metrics,
      };
    }
    let actions: PlanAction[] = [];
    let rationale = '';
    switch (strategy) {
      case 'baseline_no_action':
        rationale = 'Take no action: shows how far the cascade runs on its own.';
        break;
      case 'greedy_people':
        actions = greedyActions();
        rationale = `Repair what restores the most residents first (${describe(actions)}), earliest-finish crew for each job.`;
        break;
      case 'hospital_first':
        actions = hospitalActions();
        rationale = `Repair what protects ICU beds first, then deploy mobile generators where a hospital backup would run dry (${describe(actions)}).`;
        break;
      case 'shortest_repair_first':
        actions = shortestActions();
        rationale = `Quick wins: shortest repairs first so services return early (${describe(actions)}).`;
        break;
      case 'balanced_search': {
        const r = balancedActions();
        actions = r.actions;
        rationale = `Beam search (width ${BEAM_WIDTH}, ${r.explored} simulations) seeded with the heuristics; starts from "${r.seed}" and minimises person-hours + 40 x ICU bed-hours + 5 x outage-hours (${describe(actions)}).`;
        break;
      }
    }
    const ev = evaluate(actions);
    return {
      id: `${strategy}:${scenario.seed}:${stableHash(actions)}`,
      strategy,
      title: STRATEGY_LABELS[strategy],
      rationale,
      actions,
      claimed: ev.metrics,
    };
  }

  return { propose, evaluationsUsed: () => evals };
}
