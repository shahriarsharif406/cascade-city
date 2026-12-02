/** Pure metric computation from recorded frames (spec: cascade-engine R5, definitions in contracts/sim.ts). */
import { TICK_HOURS, type CityGraph, type SimMetrics, type TickFrame } from '../contracts';
import { getIndex } from './graph';

export function metricsFromFrames(frames: readonly TickFrame[], city: CityGraph): SimMetrics {
  const ix = getIndex(city);
  const total = ix.totalPopulation;
  const served: number[] = [];
  let personHoursLost = 0;
  let icuHours = 0;
  let outageNodeTicks = 0;
  let peak = 0;
  let depth = 0;
  let exhausted = 0;
  let cost = 0;
  let lastDisrupted = -1;
  for (let t = 0; t < frames.length; t++) {
    const f = frames[t]!;
    served.push(f.peopleServed);
    personHoursLost += (total - f.peopleServed) * TICK_HOURS;
    let down = 0;
    for (let i = 0; i < ix.ids.length; i++) {
      const s = f.nodes[ix.ids[i]!]!.status;
      if (s === 'failed' || s === 'down_dependency') down++;
    }
    for (const h of ix.hospitals) {
      const s = f.nodes[ix.ids[h]!]!.status;
      if (s === 'failed' || s === 'down_dependency') icuHours += ix.nodes[h]!.icuBeds * TICK_HOURS;
    }
    outageNodeTicks += down;
    if (down > peak) peak = down;
    if (down > 0) lastDisrupted = t;
    for (const e of f.events) {
      if (e.kind === 'cascade_failure') depth = Math.max(depth, e.depth);
      else if (e.kind === 'backup_exhausted') exhausted++;
      else if (e.kind === 'repair_started') cost += e.cost;
    }
  }
  const fullRestoreHours = lastDisrupted < 0 ? 0 : lastDisrupted === frames.length - 1 ? null : (lastDisrupted + 1) * TICK_HOURS;
  return {
    totalPopulation: total,
    peopleServedOverTime: served,
    personHoursLost,
    hospitalIcuHoursLost: icuHours,
    outageHours: outageNodeTicks * TICK_HOURS,
    cascadeDepth: depth,
    nodesDownPeak: peak,
    backupsExhausted: exhausted,
    fullRestoreHours,
    costSpent: cost,
  };
}
