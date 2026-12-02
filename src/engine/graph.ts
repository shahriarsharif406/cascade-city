/**
 * Graph indexes for a CityGraph (spec: cascade-engine design.md, task 1).
 * Pure; results are cached per CityGraph object identity (WeakMap), so callers must treat cities as immutable.
 */
import { isHardResource, type CityGraph, type CityNode, type NodeId, type ResourceType } from '../contracts';

export interface IndexedGroup {
  readonly resource: ResourceType;
  /** Provider node indices (ascending id order, same as the contract's anyOf order). */
  readonly providers: readonly number[];
}

export interface CityIndex {
  readonly nodes: readonly CityNode[];
  readonly ids: readonly NodeId[];
  readonly idToIndex: ReadonlyMap<NodeId, number>;
  /** Hard requirement groups per node (contract order). */
  readonly hardGroups: readonly (readonly IndexedGroup[])[];
  /** Soft (road) groups per node. */
  readonly roadGroups: readonly (readonly IndexedGroup[])[];
  /** Hard dependants per node (direct consumers), ascending index. */
  readonly dependants: readonly (readonly number[])[];
  readonly districts: readonly number[];
  readonly hospitals: readonly number[];
  readonly totalPopulation: number;
}

const cache = new WeakMap<CityGraph, CityIndex>();

export function getIndex(city: CityGraph): CityIndex {
  const hit = cache.get(city);
  if (hit) return hit;
  const nodes = city.nodes;
  const ids = nodes.map((n) => n.id);
  const idToIndex = new Map<NodeId, number>();
  nodes.forEach((n, i) => {
    if (!idToIndex.has(n.id)) idToIndex.set(n.id, i);
  });
  const hardGroups: IndexedGroup[][] = [];
  const roadGroups: IndexedGroup[][] = [];
  const dependantSets: Set<number>[] = nodes.map(() => new Set<number>());
  nodes.forEach((n, i) => {
    const hard: IndexedGroup[] = [];
    const soft: IndexedGroup[] = [];
    for (const g of n.requires) {
      const providers = g.anyOf.map((id) => idToIndex.get(id)).filter((x): x is number => x !== undefined);
      const ig: IndexedGroup = { resource: g.resource, providers };
      if (isHardResource(g.resource)) {
        hard.push(ig);
        for (const p of providers) dependantSets[p]!.add(i);
      } else soft.push(ig);
    }
    hardGroups.push(hard);
    roadGroups.push(soft);
  });
  const districts: number[] = [];
  const hospitals: number[] = [];
  let totalPopulation = 0;
  nodes.forEach((n, i) => {
    if (n.kind === 'district') {
      districts.push(i);
      totalPopulation += n.population;
    }
    if (n.kind === 'hospital') hospitals.push(i);
  });
  const index: CityIndex = {
    nodes,
    ids,
    idToIndex,
    hardGroups,
    roadGroups,
    dependants: dependantSets.map((s) => [...s].sort((a, b) => a - b)),
    districts,
    hospitals,
    totalPopulation,
  };
  cache.set(city, index);
  return index;
}

/** All nodes that transitively depend on `nodeId` via HARD edges, including itself, sorted by id. */
export function downstreamOf(city: CityGraph, nodeId: NodeId): readonly NodeId[] {
  const ix = getIndex(city);
  const start = ix.idToIndex.get(nodeId);
  if (start === undefined) return [];
  const seen = new Set<number>([start]);
  const stack = [start];
  while (stack.length > 0) {
    const cur = stack.pop()!;
    for (const d of ix.dependants[cur]!) {
      if (!seen.has(d)) {
        seen.add(d);
        stack.push(d);
      }
    }
  }
  return [...seen].map((i) => ix.ids[i]!).sort();
}

/** Length (edges) of the longest hard-dependency path. Nodes are in topological order. */
export function longestDependencyPath(city: CityGraph): number {
  const ix = getIndex(city);
  const longest = new Array<number>(ix.nodes.length).fill(0);
  let best = 0;
  for (let i = 0; i < ix.nodes.length; i++) {
    let l = 0;
    for (const g of ix.hardGroups[i]!) for (const p of g.providers) if (p < i) l = Math.max(l, longest[p]! + 1);
    longest[i] = l;
    best = Math.max(best, l);
  }
  return best;
}
