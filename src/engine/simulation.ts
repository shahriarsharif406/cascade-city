/**
 * Simulation core: implements the normative tick algorithm from src/contracts/sim.ts.
 * Step numbers in comments refer to that header. Pure and deterministic: no clocks, no Math.random.
 */
import {
  CREW_SPEED_UNITS_PER_TICK,
  DEPLOY_GENERATOR_TICKS,
  MOBILE_GENERATOR_HOURS,
  REFUEL_TICKS,
  ROAD_DARK_TRAVEL_MULTIPLIER,
  TICK_HOURS,
  type ActionReceipt,
  type BackupRuntime,
  type CityGraph,
  type CrewFrame,
  type CrewRuntime,
  type LoggedAction,
  type NodeFrame,
  type NodeId,
  type NodeRuntime,
  type NodeStatus,
  type PlanAction,
  type ResourceType,
  type Scenario,
  type SimEvent,
  type SimMetrics,
  type SimSnapshot,
  type SimState,
  type Simulation,
  type TickFrame,
  type TickResult,
  type UserAction,
  type Vec2,
} from '../contracts';
import { getIndex } from './graph';
import { metricsFromFrames } from './metrics';

export interface SimOptions {
  /** Keep a snapshot after every tick (needed for snapshotAt / scrubbing). Off for planner evaluations. */
  readonly snapshots: boolean;
}

const OPERATIONAL_FRAME: NodeFrame = { status: 'operational', backupFraction: null, repairProgress: null, cascadeDepth: null };
const FAILED_FRAME: NodeFrame = { status: 'failed', backupFraction: null, repairProgress: null, cascadeDepth: 0 };

const isFn = (s: NodeStatus): boolean => s === 'operational' || s === 'on_backup';

type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;

export function createSimulation(city: CityGraph, scenario: Scenario, options: SimOptions): Simulation {
  const ix = getIndex(city);
  for (const id of scenario.initialFailures) if (!ix.idToIndex.has(id)) throw new Error(`unknown node id: ${id}`);
  const horizonTicks = Math.max(0, Math.floor(scenario.horizonHours * 4));

  let state = initialState();
  let rt: NodeRuntime[] = [];
  let fn = new Uint8Array(ix.nodes.length);
  let crewList: CrewRuntime[] = [];
  let frames: TickFrame[] = [];
  let snapshots: SimSnapshot[] = [];
  bind();

  function initialState(): SimState {
    const nodes: Record<NodeId, NodeRuntime> = {};
    for (const n of ix.nodes) {
      nodes[n.id] = {
        id: n.id,
        status: 'operational',
        damaged: false,
        backups: n.backups.map((b) => ({ kind: b.kind, covers: b.covers, capacityHours: b.capacityHours, remainingHours: b.capacityHours, source: 'built_in' as const })),
        cascadeDepth: null,
        cause: null,
      };
    }
    const crews: Record<string, CrewRuntime> = {};
    for (const c of scenario.crews) crews[c.id] = { id: c.id, phase: 'idle', position: city.depot, queue: [], current: null };
    return {
      scenario,
      tick: -1,
      horizonTicks,
      nodes,
      crews,
      ledger: { budgetRemaining: scenario.resources.budget, mobileGeneratorsRemaining: scenario.resources.mobileGenerators, fuelUnitsRemaining: scenario.resources.fuelUnits },
      log: [],
      eventSeq: 0,
    };
  }

  /** Rebuild the index arrays that alias into `state`. */
  function bind(): void {
    rt = ix.ids.map((id) => state.nodes[id]!);
    fn = new Uint8Array(rt.length);
    rt.forEach((r, i) => {
      fn[i] = isFn(r.status) ? 1 : 0;
    });
    crewList = scenario.crews.map((c) => state.crews[c.id]!);
  }

  function pos(i: number): Vec2 {
    return ix.nodes[i]!.position;
  }

  function roadDark(i: number): boolean {
    for (const g of ix.roadGroups[i]!) {
      let ok = false;
      for (const p of g.providers) if (fn[p]) { ok = true; break; }
      if (!ok) return true;
    }
    return false;
  }

  function validateAction(a: UserAction): string | null {
    const idx = ix.idToIndex.get(a.nodeId);
    if (idx === undefined) return `unknown node ${a.nodeId}`;
    if (a.kind === 'inject_failure') return null;
    const crew = state.crews[a.crewId];
    if (!crew) return `unknown crew ${a.crewId}`;
    if (a.kind === 'repair') {
      const need = ix.nodes[idx]!.repair.skill;
      const spec = scenario.crews.find((c) => c.id === a.crewId)!;
      if (need !== 'general' && spec.skill !== need) return `crew ${a.crewId} (${spec.skill}) lacks skill ${need}`;
    }
    return null;
  }

  function applyAction(action: UserAction): ActionReceipt {
    if (state.tick >= horizonTicks) return { accepted: false, reason: 'simulation already finished' };
    const reason = validateAction(action);
    if (reason !== null) return { accepted: false, reason };
    state.log.push({ tick: state.tick + 1, action });
    return { accepted: true, reason: null };
  }

  function step(): TickResult {
    if (state.tick >= horizonTicks) return { frame: frames[frames.length - 1]!, done: true };
    const t = state.tick + 1;
    const events: SimEvent[] = [];
    const ev = (e: DistributiveOmit<SimEvent, 'seq'>): void => {
      events.push({ ...e, seq: state.eventSeq++ } as SimEvent);
    };
    const damage = (i: number): void => {
      const r = rt[i]!;
      if (r.damaged) return;
      r.damaged = true;
      ev({ kind: 'failure', tick: t, nodeId: r.id });
    };

    // Step 1: initial failures (t = 0), then user/plan actions logged for tick t.
    if (t === 0) for (const id of scenario.initialFailures) damage(ix.idToIndex.get(id)!);
    for (const entry of state.log) {
      if (entry.tick !== t) continue;
      const a = entry.action;
      if (a.kind === 'inject_failure') {
        const i = ix.idToIndex.get(a.nodeId);
        if (i !== undefined) damage(i);
      } else {
        state.crews[a.crewId]?.queue.push(a);
      }
    }

    // Step 2: crews, in scenario order, once the plan start tick is reached.
    if (t >= scenario.planStartTick) {
      for (const crew of crewList) {
        const cur = crew.current;
        // 2a ARRIVAL
        if (cur && t === cur.arriveTick) {
          const i = ix.idToIndex.get(cur.action.nodeId)!;
          const node = ix.nodes[i]!;
          const r = rt[i]!;
          let skip: string | null = null;
          if (cur.action.kind === 'repair') {
            if (!r.damaged) skip = 'target is not damaged';
            else if (state.ledger.budgetRemaining < node.repair.cost) skip = 'insufficient budget';
            else {
              state.ledger.budgetRemaining -= node.repair.cost;
              ev({ kind: 'repair_started', tick: t, nodeId: r.id, crewId: crew.id, doneTick: cur.doneTick, cost: node.repair.cost });
            }
          } else if (cur.action.kind === 'refuel') {
            if (!r.backups.some((b) => b.kind === 'generator')) skip = 'target has no generator';
            else if (state.ledger.fuelUnitsRemaining <= 0) skip = 'no fuel left';
            else state.ledger.fuelUnitsRemaining--;
          } else if (state.ledger.mobileGeneratorsRemaining <= 0) skip = 'no mobile generator left';
          else state.ledger.mobileGeneratorsRemaining--;
          crew.position = cur.to;
          if (skip !== null) {
            ev({ kind: 'action_skipped', tick: t, nodeId: r.id, crewId: crew.id, action: cur.action.kind, reason: skip });
            crew.current = null;
            crew.phase = 'idle';
          } else crew.phase = 'work';
        }
        // 2b COMPLETION
        const cur2 = crew.current;
        if (cur2 && t === cur2.doneTick) {
          const i = ix.idToIndex.get(cur2.action.nodeId)!;
          const r = rt[i]!;
          if (cur2.action.kind === 'repair') {
            r.damaged = false;
            ev({ kind: 'repair_completed', tick: t, nodeId: r.id, crewId: crew.id });
          } else if (cur2.action.kind === 'refuel') {
            for (const b of r.backups) if (b.kind === 'generator') b.remainingHours = b.capacityHours;
            ev({ kind: 'refueled', tick: t, nodeId: r.id, crewId: crew.id });
          } else {
            const mobile = r.backups.find((b) => b.source === 'mobile');
            if (mobile) mobile.remainingHours = mobile.capacityHours;
            else r.backups.push({ kind: 'generator', covers: 'power', capacityHours: MOBILE_GENERATOR_HOURS, remainingHours: MOBILE_GENERATOR_HOURS, source: 'mobile' });
            ev({ kind: 'generator_deployed', tick: t, nodeId: r.id, crewId: crew.id });
          }
          crew.position = cur2.to;
          crew.current = null;
          crew.phase = 'idle';
        }
        // 2c DISPATCH
        if (!crew.current && crew.queue.length > 0) {
          const action = crew.queue.shift()!;
          const i = ix.idToIndex.get(action.nodeId);
          if (i === undefined) continue;
          const target = pos(i);
          let travel = Math.max(1, Math.ceil(Math.hypot(target.x - crew.position.x, target.z - crew.position.z) / CREW_SPEED_UNITS_PER_TICK));
          if (roadDark(i)) travel *= ROAD_DARK_TRAVEL_MULTIPLIER;
          const work = action.kind === 'repair' ? ix.nodes[i]!.repair.ticks : action.kind === 'refuel' ? REFUEL_TICKS : DEPLOY_GENERATOR_TICKS;
          const arriveTick = t + travel;
          crew.current = { action, from: crew.position, to: target, departTick: t, arriveTick, doneTick: arriveTick + work };
          crew.phase = 'travel';
          ev({ kind: 'crew_dispatched', tick: t, nodeId: action.nodeId, crewId: crew.id, action: action.kind, arriveTick });
        }
      }
    }

    // Repair progress for display (crews currently working on a repair).
    const progress = new Map<number, number>();
    const crewFrames: CrewFrame[] = crewList.map((c) => {
      const cur = c.current;
      if (!cur) return { crewId: c.id, phase: 'idle', targetNodeId: null, from: c.position, to: c.position, progress: 0 };
      if (c.phase === 'travel') {
        const span = Math.max(1, cur.arriveTick - cur.departTick);
        return { crewId: c.id, phase: 'travel', targetNodeId: cur.action.nodeId, from: cur.from, to: cur.to, progress: Math.min(1, (t - cur.departTick) / span) };
      }
      const span = Math.max(1, cur.doneTick - cur.arriveTick);
      const p = Math.min(1, (t - cur.arriveTick) / span);
      if (cur.action.kind === 'repair') progress.set(ix.idToIndex.get(cur.action.nodeId)!, p);
      return { crewId: c.id, phase: 'work', targetNodeId: cur.action.nodeId, from: cur.to, to: cur.to, progress: p };
    });

    // Step 3 + 4: statuses in topological order, transition events, frame.
    const nodesFrame: Record<NodeId, NodeFrame> = {};
    let served = 0;
    for (let i = 0; i < rt.length; i++) {
      const r = rt[i]!;
      const prev = r.status;
      let status: NodeStatus;
      let used: BackupRuntime[] | null = null;
      let firstUnsat: { resource: ResourceType; first: number } | null = null;
      let allCovered = true;
      if (r.damaged) {
        status = 'failed';
      } else {
        for (const g of ix.hardGroups[i]!) {
          let sat = false;
          for (const p of g.providers) if (fn[p]) { sat = true; break; }
          if (sat) continue;
          if (firstUnsat === null) firstUnsat = { resource: g.resource, first: g.providers[0]! };
          let cover: BackupRuntime | null = null;
          for (const b of r.backups) if (b.covers === g.resource && b.remainingHours > 0) { cover = b; break; }
          if (cover === null) allCovered = false;
          else if (used === null) used = [cover];
          else if (!used.includes(cover)) used.push(cover);
        }
        status = firstUnsat === null ? 'operational' : allCovered ? 'on_backup' : 'down_dependency';
      }
      // cascade bookkeeping
      let backupFraction: number | null = null;
      const startedRemaining = used !== null ? used[0]!.remainingHours : 0;
      if (status === 'failed') {
        r.cascadeDepth = 0;
        r.cause = null;
      } else if (status === 'down_dependency') {
        const causeIdx = firstUnsat!.first;
        r.cause = ix.ids[causeIdx]!;
        r.cascadeDepth = (rt[causeIdx]!.cascadeDepth ?? 0) + 1;
      } else {
        r.cascadeDepth = null;
        r.cause = null;
      }
      const exhaustedNow: BackupRuntime[] = [];
      if (status === 'on_backup' && used !== null) {
        for (const b of used) {
          const before = b.remainingHours;
          b.remainingHours = Math.max(0, before - TICK_HOURS);
          if (before > 0 && b.remainingHours === 0) exhaustedNow.push(b);
          const f = b.remainingHours / b.capacityHours;
          if (backupFraction === null || f < backupFraction) backupFraction = f;
        }
      }
      r.status = status;
      fn[i] = isFn(status) ? 1 : 0;
      if (status === 'down_dependency' && prev !== 'down_dependency') {
        ev({ kind: 'cascade_failure', tick: t, nodeId: r.id, cause: r.cause!, resource: firstUnsat!.resource, depth: r.cascadeDepth! });
      }
      if (status === 'on_backup' && prev !== 'on_backup') {
        ev({ kind: 'backup_started', tick: t, nodeId: r.id, backup: used![0]!.kind, remainingHours: startedRemaining });
      }
      if (isFn(status) && !isFn(prev)) ev({ kind: 'restored', tick: t, nodeId: r.id });
      for (const b of exhaustedNow) ev({ kind: 'backup_exhausted', tick: t, nodeId: r.id, backup: b.kind });

      const prog = progress.get(i);
      let nf: NodeFrame;
      if (status === 'operational' && prog === undefined) nf = OPERATIONAL_FRAME;
      else if (status === 'failed' && prog === undefined) nf = FAILED_FRAME;
      else nf = { status, backupFraction, repairProgress: prog ?? null, cascadeDepth: r.cascadeDepth };
      nodesFrame[r.id] = nf;
      if (fn[i] && ix.nodes[i]!.kind === 'district') served += ix.nodes[i]!.population;
    }

    const frame: TickFrame = { tick: t, nodes: nodesFrame, crews: crewFrames, peopleServed: served, events };
    frames.push(frame);
    state.tick = t;
    if (options.snapshots) snapshots.push({ tick: t, state: structuredClone(state) });
    return { frame, done: t >= horizonTicks };
  }

  function run(untilTick: number): readonly TickFrame[] {
    const target = Math.min(untilTick, horizonTicks);
    const start = frames.length;
    while (state.tick < target) step();
    return frames.slice(start);
  }

  function restore(snapshot: SimSnapshot): void {
    const next = structuredClone(snapshot.state);
    const have = frames.length > snapshot.tick && (!options.snapshots || snapshots.length > snapshot.tick);
    if (!have) {
      // Foreign snapshot: rebuild frames by replaying its log on a fresh run of the same scenario.
      const replay = createSimulation(city, next.scenario, options);
      for (let t = 0; t <= snapshot.tick; t++) {
        for (const l of next.log) if (l.tick === t) injectLogged(replay, l);
        replay.run(t);
      }
      frames = [...replay.getFrames()];
      snapshots = options.snapshots ? [...replaySnapshots(replay, snapshot.tick)] : [];
    } else {
      frames = frames.slice(0, snapshot.tick + 1);
      snapshots = snapshots.slice(0, snapshot.tick + 1);
    }
    state = next;
    bind();
  }

  function snapshotAt(tick: number): SimSnapshot {
    if (!options.snapshots) throw new Error('snapshots are disabled for this simulation');
    const s = snapshots[tick];
    if (!s) throw new Error(`tick ${tick} has not been evaluated`);
    return structuredClone(s);
  }

  return {
    city,
    scenario,
    getState: () => state,
    step,
    run,
    runToEnd: () => run(horizonTicks),
    applyAction,
    applyPlan: (actions: readonly PlanAction[]) => actions.map((a) => applyAction(a)),
    getFrames: () => frames,
    getMetrics: (): SimMetrics => metricsFromFrames(frames, city),
    snapshot: () => ({ tick: state.tick, state: structuredClone(state) }),
    snapshotAt,
    restore,
    getLog: (): readonly LoggedAction[] => state.log,
  };
}

/** Re-apply a logged action at its original tick during replay (the sim must be at tick - 1). */
function injectLogged(sim: Simulation, l: LoggedAction): void {
  if (sim.getState().tick === l.tick - 1) sim.applyAction(l.action);
}

function replaySnapshots(sim: Simulation, upTo: number): SimSnapshot[] {
  const out: SimSnapshot[] = [];
  for (let t = 0; t <= upTo; t++) out.push(sim.snapshotAt(t));
  return out;
}
