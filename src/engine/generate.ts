/**
 * Deterministic synthetic-city generator (spec: cascade-engine design.md "Generation algorithm", R1.1-R1.8).
 * Same (seed, size) => deep-equal CityGraph. Randomness only via createRng(deriveSeed(seed, label)).
 * Guarantees a "hub" substation (nearest the centre) that powers a single-fed hospital, a pump chain whose
 * tower single-feeds districts, and >= 3 telecom towers, so the substation_out hero is always available.
 */
import {
  CITY_SIZE_SPEC,
  KIND_META,
  makeNodeId,
  createRng,
  deriveSeed,
  type BackupSpec,
  type CityGraph,
  type CityNode,
  type CitySize,
  type NodeId,
  type NodeKind,
  type RepairSpec,
  type RequirementGroup,
  type ResourceType,
  type Rng,
  type TerrainSpec,
  type Vec2,
} from '../contracts';
import { createPlacer, dist, farthestPoints, kmeans, makeRiver, mstEdges, round1 } from './layout';
import { NAME_WORDS } from './names';

interface Site {
  readonly id: NodeId;
  readonly kind: NodeKind;
  readonly pos: Vec2;
  readonly r: number;
  readonly name: string;
}
interface Wiring {
  requires: RequirementGroup[];
  backups: BackupSpec[];
  population: number;
  icuBeds: number;
}

const FOOT: Record<NodeKind, number> = {
  power_plant: 12, substation: 6, telecom_tower: 3, traffic_signals: 2.5, water_plant: 9,
  pump_station: 5, water_tower: 4.5, hospital: 7, fire_station: 5.5, district: 13,
};
const REPAIR_BASE: Record<NodeKind, [number, number]> = {
  power_plant: [32, 300], substation: [12, 120], water_plant: [24, 200], pump_station: [8, 80], water_tower: [10, 90],
  telecom_tower: [6, 60], traffic_signals: [3, 20], hospital: [16, 150], fire_station: [8, 60], district: [6, 40],
};

const group = (resource: ResourceType, ids: readonly NodeId[]): RequirementGroup => ({ resource, anyOf: [...new Set(ids)].sort() });
const byDist = <T extends { pos: Vec2; id: NodeId }>(items: readonly T[], p: Vec2): T[] =>
  [...items].sort((a, b) => dist(a.pos, p) - dist(b.pos, p) || (a.id < b.id ? -1 : 1));
const nearestIds = (items: readonly Site[], p: Vec2, k: number): NodeId[] => byDist(items, p).slice(0, k).map((s) => s.id);

export function generateCity(seed: number, size: CitySize): CityGraph {
  const spec = CITY_SIZE_SPEC[size];
  const extent = spec.extent;
  const c = spec.counts;
  const u = extent / 200;
  const rng = createRng(deriveSeed(seed, 'city'));
  const nameRng = createRng(deriveSeed(seed, 'names'));
  const terrainRng = createRng(deriveSeed(seed, 'terrain'));
  const river = makeRiver(terrainRng, extent);
  const waterWidth = round1(terrainRng.range(12, 18) * Math.max(0.7, u));
  const placer = createPlacer(extent, river, waterWidth, 3);
  const r = (k: NodeKind) => FOOT[k] * u;

  const sites: Record<NodeKind, Site[]> = {
    power_plant: [], substation: [], water_plant: [], pump_station: [], water_tower: [],
    hospital: [], telecom_tower: [], traffic_signals: [], fire_station: [], district: [],
  };
  const nameBag = new Map<NodeKind, string[]>();
  const nextName = (kind: NodeKind): string => {
    let bag = nameBag.get(kind);
    if (!bag || bag.length === 0) bag = nameRng.shuffle(NAME_WORDS);
    nameBag.set(kind, bag);
    return `${bag.pop()!} ${KIND_META[kind].label}`;
  };
  const add = (kind: NodeKind, target: Vec2): Site => {
    const pos = placer.place(target, r(kind));
    const site: Site = { id: makeNodeId(kind, sites[kind].length + 1), kind, pos, r: r(kind), name: nextName(kind) };
    sites[kind].push(site);
    return site;
  };

  // ---- Districts on a jittered grid (70% of extent), populations weighted toward the centre.
  const nd = c.district;
  const cols = Math.ceil(Math.sqrt(nd));
  const rows = Math.ceil(nd / cols);
  const span = extent * 0.72;
  const cells: Vec2[] = [];
  for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) cells.push({ x: -span + ((i + 0.5) * 2 * span) / cols, z: -span + ((j + 0.5) * 2 * span) / rows });
  const picked = rng.shuffle(cells).slice(0, nd);
  const popOf = new Map<NodeId, number>();
  picked.forEach((cell) => {
    const t = { x: cell.x + rng.range(-0.3, 0.3) * ((2 * span) / cols), z: cell.z + rng.range(-0.3, 0.3) * ((2 * span) / rows) };
    const s = add('district', t);
    const centrality = 1.3 - 0.6 * Math.min(1, Math.hypot(s.pos.x, s.pos.z) / extent);
    popOf.set(s.id, Math.round((rng.int(24, 90) * 100 * centrality) / 50) * 50);
  });
  const dpos = sites.district.map((s) => s.pos);

  // ---- Substations at Lloyd centroids; hub = nearest the centre.
  kmeans(rng, dpos, c.substation).forEach((t) => add('substation', t));
  const hub = byDist(sites.substation, { x: 0, z: 0 })[0]!;

  // ---- Water plants near the river (outskirts), power plants at the edge.
  for (let i = 0; i < c.water_plant; i++) {
    const frac = c.water_plant === 1 ? 0.18 : 0.15 + 0.7 * (i / (c.water_plant - 1));
    const p = river[Math.round(frac * (river.length - 1))]!;
    const n = Math.hypot(p.x, p.z) || 1;
    const off = waterWidth / 2 + r('water_plant') + 8;
    add('water_plant', { x: p.x - (p.x / n) * off, z: p.z - (p.z / n) * off });
  }
  const a0 = rng.range(0, Math.PI * 2);
  for (let i = 0; i < c.power_plant; i++) {
    const a = a0 + (i * Math.PI * 2) / c.power_plant + rng.range(-0.3, 0.3);
    add('power_plant', { x: Math.cos(a) * extent * 0.84, z: Math.sin(a) * extent * 0.84 });
  }

  // ---- Water towers (k-means over districts) and pumps between plant and tower.
  kmeans(rng, dpos, c.water_tower).forEach((t) => add('water_tower', t));
  sites.water_tower.forEach((tw) => {
    const wp = byDist(sites.water_plant, tw.pos)[0]!;
    add('pump_station', { x: (wp.pos.x + tw.pos.x) / 2, z: (wp.pos.z + tw.pos.z) / 2 });
  });

  // ---- Hospitals (first beside the hub), fire stations, telecom towers.
  add('hospital', { x: hub.pos.x + 20 * u, z: hub.pos.z + 14 * u });
  while (sites.hospital.length < c.hospital) {
    const hs = sites.hospital.map((h) => h.pos);
    const best = [...sites.district].sort(
      (a, b) =>
        (popOf.get(b.id)! * Math.min(...hs.map((h) => dist(h, b.pos))) - popOf.get(a.id)! * Math.min(...hs.map((h) => dist(h, a.pos)))) ||
        (a.id < b.id ? -1 : 1),
    )[0]!;
    add('hospital', best.pos);
  }
  farthestPoints(dpos, c.fire_station, [], { x: -extent, z: extent }).forEach((t) => add('fire_station', t));
  const grid: Vec2[] = [];
  for (let i = 0; i < 7; i++) for (let j = 0; j < 7; j++) grid.push({ x: ((i - 3) / 3) * extent * 0.8, z: ((j - 3) / 3) * extent * 0.8 });
  farthestPoints(grid, c.telecom_tower, [], hub.pos).forEach((t) => add('telecom_tower', t));

  // ---- Roads (MST over districts) and traffic signals at junction midpoints.
  const roads: Vec2[][] = mstEdges(dpos).map(([i, j]) => [dpos[i]!, dpos[j]!]);
  const junctions = rng.shuffle(roads);
  for (let i = 0; i < c.traffic_signals; i++) {
    const seg = junctions[i % junctions.length]!;
    const t = rng.range(0.35, 0.65);
    add('traffic_signals', { x: seg[0]!.x + (seg[1]!.x - seg[0]!.x) * t, z: seg[0]!.z + (seg[1]!.z - seg[0]!.z) * t });
  }
  const depot = placer.place({ x: hub.pos.x - 30 * u, z: hub.pos.z - 24 * u }, 6 * u);

  // ---- Wiring ----------------------------------------------------------------------------------
  const W = new Map<NodeId, Wiring>();
  const wire = (s: Site, requires: RequirementGroup[], backups: BackupSpec[] = [], population = 0, icuBeds = 0) => W.set(s.id, { requires, backups, population, icuBeds });
  const subs = sites.substation;
  const nearestSub = (p: Vec2, avoid?: NodeId): Site => byDist(avoid ? subs.filter((s) => s.id !== avoid) : subs, p)[0]!;

  sites.power_plant.forEach((s) => wire(s, []));
  sites.substation.forEach((s) => {
    const plants = byDist(sites.power_plant, s.pos);
    const ids = [plants[0]!.id];
    if (plants.length > 1 && rng.chance(0.5)) ids.push(plants[1]!.id);
    wire(s, [group('power', ids)]);
  });

  // Telecom: nearest substation, but the hub keeps at least min(3, n) towers.
  const telSub = new Map<NodeId, NodeId>(sites.telecom_tower.map((t) => [t.id, nearestSub(t.pos).id]));
  const need = Math.min(3, sites.telecom_tower.length);
  for (const t of byDist(sites.telecom_tower, hub.pos)) {
    const onHub = [...telSub.values()].filter((v) => v === hub.id).length;
    if (onHub >= need) break;
    telSub.set(t.id, hub.id);
  }
  sites.telecom_tower.forEach((t) => wire(t, [group('power', [telSub.get(t.id)!])], [{ kind: 'battery', covers: 'power', capacityHours: rng.int(4, 10) / 2 }]));
  sites.traffic_signals.forEach((t) => {
    const batt: BackupSpec[] = rng.chance(0.5) ? [{ kind: 'battery', covers: 'power', capacityHours: rng.pick([0.5, 1]) }] : [];
    wire(t, [group('power', [nearestSub(t.pos).id])], batt);
  });
  sites.water_plant.forEach((s) => wire(s, [group('power', [nearestSub(s.pos, subs.length > 1 ? hub.id : undefined).id])]));

  // Pumps: power from nearest substation (>= 1 on hub, >= 1 off hub), water from the water plant(s).
  const pumpSub = new Map<NodeId, NodeId>(sites.pump_station.map((p) => [p.id, nearestSub(p.pos).id]));
  if (![...pumpSub.values()].includes(hub.id)) pumpSub.set(byDist(sites.pump_station, hub.pos)[0]!.id, hub.id);
  if (subs.length > 1 && sites.pump_station.length > 1 && [...pumpSub.values()].every((v) => v === hub.id)) {
    const far = byDist(sites.pump_station, hub.pos).at(-1)!;
    pumpSub.set(far.id, nearestSub(far.pos, hub.id).id);
  }
  const heroPump = byDist(sites.pump_station.filter((p) => pumpSub.get(p.id) === hub.id), hub.pos)[0]!;
  sites.pump_station.forEach((p) => {
    const wp = byDist(sites.water_plant, p.pos).slice(0, 2).map((w) => w.id);
    wire(p, [group('power', [pumpSub.get(p.id)!]), group('water', wp)]);
  });

  // Towers: tower i is fed by pump i (+ sometimes a neighbour); the hero pump's tower is single-fed.
  let heroTower = sites.water_tower[0]!;
  sites.water_tower.forEach((tw, i) => {
    const own = sites.pump_station[i]!;
    const ids = [own.id];
    if (own.id !== heroPump.id && sites.pump_station.length > 1 && rng.chance(0.35)) ids.push(byDist(sites.pump_station.filter((p) => p.id !== own.id), tw.pos)[0]!.id);
    if (own.id === heroPump.id) heroTower = tw;
    wire(tw, [group('water', ids)], [{ kind: 'reservoir', covers: 'water', capacityHours: rng.int(6, 10) }]);
  });

  const trafficNear = (p: Vec2, two: boolean) => nearestIds(sites.traffic_signals, p, two ? 2 : 1);

  // Districts: power 1-2 substations (>= 50% redundant), water 1-2 towers, road 1-2 signals.
  const two = new Map<NodeId, boolean>(sites.district.map((d) => [d.id, rng.chance(0.5)]));
  const minTwo = Math.ceil(nd * 0.5);
  const upgrade = byDist(sites.district, { x: 0, z: 0 }).reverse();
  for (const d of upgrade) {
    if ([...two.values()].filter(Boolean).length >= minTwo) break;
    two.set(d.id, true);
  }
  const heroDistricts = new Set(byDist(sites.district, heroTower.pos).slice(0, 2).map((d) => d.id));
  sites.district.forEach((d) => {
    const water = heroDistricts.has(d.id) ? [heroTower.id] : nearestIds(sites.water_tower, d.pos, rng.chance(0.4) ? 2 : 1);
    wire(d, [group('power', nearestIds(subs, d.pos, two.get(d.id)! ? 2 : 1)), group('water', water), group('road', trafficNear(d.pos, rng.chance(0.5)))], [], popOf.get(d.id)!);
  });

  // Hospitals: the first is single-fed by the hub (hero drains its generator); others 1-2 substations.
  sites.hospital.forEach((h, i) => {
    const power = i === 0 ? [hub.id] : nearestIds(subs, h.pos, rng.chance(0.5) ? 2 : 1);
    wire(
      h,
      [group('power', power), group('water', nearestIds(sites.water_tower, h.pos, rng.chance(0.4) ? 2 : 1)), group('road', trafficNear(h.pos, true))],
      [
        { kind: 'generator', covers: 'power', capacityHours: i === 0 ? rng.int(6, 8) : rng.int(8, 12) },
        { kind: 'reservoir', covers: 'water', capacityHours: 4 },
      ],
      0,
      rng.int(4, 12) * 5,
    );
  });
  sites.fire_station.forEach((f) =>
    wire(
      f,
      [group('power', nearestIds(subs, f.pos, rng.chance(0.3) ? 2 : 1)), group('telecom', nearestIds(sites.telecom_tower, f.pos, 2)), group('road', trafficNear(f.pos, true))],
      [{ kind: 'generator', covers: 'power', capacityHours: 24 }],
    ),
  );

  // ---- Assemble ----------------------------------------------------------------------------------
  const resOrder: Record<string, number> = { power: 0, water: 1, telecom: 2, road: 3 };
  const nodes: CityNode[] = [];
  for (const kind of Object.keys(sites) as NodeKind[]) {
    for (const s of sites[kind]) {
      const w = W.get(s.id)!;
      const [bt, bc] = REPAIR_BASE[kind];
      const repair: RepairSpec = {
        ticks: Math.max(1, Math.round(bt * rng.range(0.8, 1.2))),
        cost: Math.max(1, Math.round(bc * rng.range(0.8, 1.2))),
        skill: KIND_META[kind].defaultSkill,
      };
      nodes.push({
        id: s.id, kind, name: s.name, position: s.pos, footprint: round1(s.r), population: w.population, icuBeds: w.icuBeds,
        capacity: rng.int(5, 40) * 10, provides: KIND_META[kind].provides, requires: [...w.requires].sort((a, b) => resOrder[a.resource]! - resOrder[b.resource]!),
        backups: w.backups, repair,
      });
    }
  }
  nodes.sort((a, b) => KIND_META[a.kind].rank - KIND_META[b.kind].rank || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

  const parks = makeParks(terrainRng, extent, river, waterWidth, placer.discs, u);
  const terrain: TerrainSpec = { water: river, waterWidth, parks, roads };
  return { version: 1, seed: seed >>> 0, size, extent, nodes, depot, terrain };
}

function makeParks(rng: Rng, extent: number, river: readonly Vec2[], width: number, discs: readonly { x: number; z: number; r: number }[], u: number) {
  const parks: { center: Vec2; radius: number }[] = [];
  const want = rng.int(2, 4);
  for (let attempt = 0; attempt < 300 && parks.length < want; attempt++) {
    const radius = round1(rng.range(14, 26) * Math.max(0.7, u));
    const center = { x: round1(rng.range(-0.85, 0.85) * extent), z: round1(rng.range(-0.85, 0.85) * extent) };
    if (Math.abs(center.x) + radius > extent || Math.abs(center.z) + radius > extent) continue;
    if (discs.some((d) => Math.hypot(center.x - d.x, center.z - d.z) < radius + d.r + 4)) continue;
    if (parks.some((p) => dist(p.center, center) < p.radius + radius + 4)) continue;
    let minRiver = Infinity;
    for (let i = 0; i + 1 < river.length; i++) {
      const a = river[i]!;
      const b = river[i + 1]!;
      for (let t = 0; t <= 1; t += 0.1) minRiver = Math.min(minRiver, Math.hypot(center.x - (a.x + (b.x - a.x) * t), center.z - (a.z + (b.z - a.z) * t)));
    }
    if (minRiver < radius + width / 2 + 2) continue;
    parks.push({ center, radius });
  }
  return parks;
}
