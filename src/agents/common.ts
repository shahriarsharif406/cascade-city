/** Shared helpers for the agent council (pure; agents only see the EngineAPI and contracts). */
import {
  CREW_SPEED_UNITS_PER_TICK,
  DEPLOY_GENERATOR_TICKS,
  REFUEL_TICKS,
  type CityGraph,
  type CityNode,
  type NodeId,
  type PlanAction,
  type Scenario,
  type SimMetrics,
  type Vec2,
} from '../contracts';

/** Planner / Reviewer objective (agent-planner R2.3): lower is better. */
export function objective(m: SimMetrics): number {
  return m.personHoursLost + 40 * m.hospitalIcuHoursLost + 5 * m.outageHours;
}

export function nodeMap(city: CityGraph): ReadonlyMap<NodeId, CityNode> {
  return new Map(city.nodes.map((n) => [n.id, n]));
}

export const fmt = (v: number): string => Math.round(v).toLocaleString('en-US');

interface CrewState {
  readonly id: string;
  readonly skill: string;
  readonly pos: Vec2;
  readonly avail: number;
}

/**
 * Approximate crew schedule used ONLY to pick crews (earliest finish, ties by crew order).
 * It ignores road-dark slowdowns; the real timing always comes from the engine.
 */
export class Scheduler {
  private constructor(private readonly crews: readonly CrewState[], private readonly startTick: number) {}

  static create(city: CityGraph, scenario: Scenario): Scheduler {
    return new Scheduler(
      scenario.crews.map((c) => ({ id: c.id, skill: c.skill, pos: city.depot, avail: scenario.planStartTick })),
      scenario.planStartTick,
    );
  }

  /** Pick the earliest-finish capable crew for an action; returns the action and the advanced scheduler. */
  assign(kind: PlanAction['kind'], node: CityNode): { action: PlanAction; finish: number; next: Scheduler } | null {
    let best: { i: number; finish: number } | null = null;
    this.crews.forEach((c, i) => {
      if (kind === 'repair' && node.repair.skill !== 'general' && c.skill !== node.repair.skill) return;
      const travel = Math.max(1, Math.ceil(Math.hypot(node.position.x - c.pos.x, node.position.z - c.pos.z) / CREW_SPEED_UNITS_PER_TICK));
      const work = kind === 'repair' ? node.repair.ticks : kind === 'refuel' ? REFUEL_TICKS : DEPLOY_GENERATOR_TICKS;
      const finish = Math.max(c.avail, this.startTick) + travel + work;
      if (best === null || finish < best.finish) best = { i, finish };
    });
    if (best === null) return null;
    const chosen = this.crews[(best as { i: number }).i]!;
    const finish = (best as { finish: number }).finish;
    const next = new Scheduler(
      this.crews.map((c) => (c === chosen ? { ...c, pos: node.position, avail: finish } : c)),
      this.startTick,
    );
    return { action: { kind, nodeId: node.id, crewId: chosen.id }, finish, next };
  }

  /** Replay existing actions to reach the scheduler state after them (crew choice is taken from the actions). */
  advance(actions: readonly PlanAction[], nodes: ReadonlyMap<NodeId, CityNode>): Scheduler {
    let s: Scheduler = this;
    for (const a of actions) {
      const node = nodes.get(a.nodeId);
      if (!node) continue;
      const c = s.crews.find((x) => x.id === a.crewId);
      if (!c) continue;
      const travel = Math.max(1, Math.ceil(Math.hypot(node.position.x - c.pos.x, node.position.z - c.pos.z) / CREW_SPEED_UNITS_PER_TICK));
      const work = a.kind === 'repair' ? node.repair.ticks : a.kind === 'refuel' ? REFUEL_TICKS : DEPLOY_GENERATOR_TICKS;
      const finish = Math.max(c.avail, s.startTick) + travel + work;
      s = new Scheduler(
        s.crews.map((x) => (x === c ? { ...x, pos: node.position, avail: finish } : x)),
        s.startTick,
      );
    }
    return s;
  }
}
