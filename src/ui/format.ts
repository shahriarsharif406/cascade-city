/** Pure UI math (testable): KPI derivation from city + frame. */
import { isFunctional, type CityGraph, type CityNode, type TickFrame } from '../contracts';

export interface Kpis {
  readonly served: number;
  readonly total: number;
  readonly noPower: number;
  readonly noWater: number;
  readonly noTelecom: number;
  readonly down: number;
  readonly nodes: number;
  readonly icuAtRisk: number;
  readonly icuTotal: number;
}

function groupSatisfied(frame: TickFrame, anyOf: readonly string[]): boolean {
  return anyOf.some((id) => {
    const nf = frame.nodes[id];
    return nf ? isFunctional(nf.status) : true;
  });
}

export function computeKpis(city: CityGraph, frame: TickFrame): Kpis {
  let total = 0, noPower = 0, noWater = 0, noTelecom = 0, down = 0, icuAtRisk = 0, icuTotal = 0;
  for (const n of city.nodes as readonly CityNode[]) {
    const nf = frame.nodes[n.id];
    if (!nf) continue;
    if (!isFunctional(nf.status)) down++;
    if (n.kind === 'hospital') {
      icuTotal += n.icuBeds;
      if (nf.status !== 'operational') icuAtRisk += n.icuBeds;
    }
    if (n.kind === 'district') {
      total += n.population;
      for (const g of n.requires) {
        if (groupSatisfied(frame, g.anyOf)) continue;
        if (g.resource === 'power') noPower += n.population;
        else if (g.resource === 'water') noWater += n.population;
        else if (g.resource === 'telecom') noTelecom += n.population;
      }
    }
  }
  return { served: frame.peopleServed, total, noPower, noWater, noTelecom, down, nodes: city.nodes.length, icuAtRisk, icuTotal };
}

/** Node with the largest hard-dependency fan-out among substations (the demo "hero"). */
export function pickHeroSubstation(city: CityGraph, downstream: (id: string) => readonly string[]): string | null {
  let best: string | null = null, bestN = -1;
  for (const n of city.nodes) {
    if (n.kind !== 'substation') continue;
    const d = downstream(n.id).length;
    if (d > bestN || (d === bestN && best !== null && n.id < best)) {
      best = n.id;
      bestN = d;
    }
  }
  return best;
}
