/**
 * Pure layout helpers (no THREE, no DOM): terrain field, smoothed polylines, tree scatter,
 * district lot layout, node geometry sizing. Fully testable in Node (P18).
 */
import { createRng, deriveSeed, type CityGraph, type CityNode, type NodeKind, type Vec2 } from '../contracts';

export function smoothstep(a: number, b: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

/** Reference footprint radius + visual height per node kind (before scaling to node.footprint). */
export const KIND_REF: Readonly<Record<NodeKind, { readonly radius: number; readonly height: number }>> = {
  power_plant: { radius: 12, height: 26 },
  substation: { radius: 7, height: 8 },
  water_plant: { radius: 9, height: 5 },
  pump_station: { radius: 5, height: 5 },
  water_tower: { radius: 4, height: 15 },
  hospital: { radius: 8, height: 12 },
  telecom_tower: { radius: 3, height: 24 },
  traffic_signals: { radius: 3, height: 5 },
  fire_station: { radius: 6, height: 6 },
  district: { radius: 16, height: 14 },
};

export function nodeScale(node: CityNode): number {
  if (node.kind === 'district') return 1;
  // infrastructure is drawn a little oversized so it stays legible inside the dense town
  const s = (node.footprint / KIND_REF[node.kind].radius) * 1.3;
  return Math.min(2.9, Math.max(0.75, Number.isFinite(s) ? s : 1));
}
export function nodeHeight(node: CityNode): number {
  return node.kind === 'district' ? KIND_REF.district.height : KIND_REF[node.kind].height * nodeScale(node);
}
/** Radius used for ground rings, picking and exclusion zones. */
export function nodeRadius(node: CityNode): number {
  return node.kind === 'district' ? Math.max(node.footprint, 8) : Math.max(node.footprint, KIND_REF[node.kind].radius * nodeScale(node), 3);
}

// ---------- polylines ----------
export function smoothPolyline(pts: readonly Vec2[], perSeg = 6): Vec2[] {
  if (pts.length < 3) return pts.map((p) => ({ x: p.x, z: p.z }));
  const out: Vec2[] = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)]!, p1 = pts[i]!, p2 = pts[i + 1]!, p3 = pts[Math.min(pts.length - 1, i + 2)]!;
    for (let k = 0; k < perSeg; k++) {
      const t = k / perSeg, t2 = t * t, t3 = t2 * t;
      const f = (a: number, b: number, c: number, d: number) => 0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
      out.push({ x: f(p0.x, p1.x, p2.x, p3.x), z: f(p0.z, p1.z, p2.z, p3.z) });
    }
  }
  const last = pts[pts.length - 1]!;
  out.push({ x: last.x, z: last.z });
  return out;
}

/** Extend both ends along their end direction (in `step` increments) so rivers run off the world. */
export function extendPolyline(pts: readonly Vec2[], by: number, step = 24): Vec2[] {
  if (pts.length < 2) return pts.map((p) => ({ x: p.x, z: p.z }));
  // direction from a point ~40 units inside the end, so smoothing wiggles do not skew it
  const tail = (end: Vec2, from: number): Vec2 => {
    let acc = 0;
    const idx = from < 0 ? pts.length - 1 : 0;
    let prev = pts[idx]!;
    for (let i = idx + (from < 0 ? -1 : 1); i >= 0 && i < pts.length; i += from < 0 ? -1 : 1) {
      acc += Math.hypot(pts[i]!.x - prev.x, pts[i]!.z - prev.z);
      prev = pts[i]!;
      if (acc > 40) break;
    }
    const dx = end.x - prev.x, dz = end.z - prev.z, l = Math.hypot(dx, dz) || 1;
    return { x: dx / l, z: dz / l };
  };
  const first = pts[0]!, last = pts[pts.length - 1]!;
  const da = tail(first, 1), db = tail(last, -1);
  const head: Vec2[] = [], end: Vec2[] = [];
  for (let d = by; d > 0; d -= step) head.push({ x: first.x + da.x * d, z: first.z + da.z * d });
  for (let d = step; d <= by; d += step) end.push({ x: last.x + db.x * d, z: last.z + db.z * d });
  return [...head, ...pts.map((p) => ({ x: p.x, z: p.z })), ...end];
}

export function distToSegment(px: number, pz: number, a: Vec2, b: Vec2): number {
  const dx = b.x - a.x, dz = b.z - a.z;
  const l2 = dx * dx + dz * dz;
  let t = l2 > 0 ? ((px - a.x) * dx + (pz - a.z) * dz) / l2 : 0;
  t = Math.min(1, Math.max(0, t));
  return Math.hypot(px - (a.x + t * dx), pz - (a.z + t * dz));
}
export function distToPolyline(px: number, pz: number, poly: readonly Vec2[]): number {
  let best = Infinity;
  for (let i = 0; i < poly.length - 1; i++) {
    const d = distToSegment(px, pz, poly[i]!, poly[i + 1]!);
    if (d < best) best = d;
  }
  return best;
}

// ---------- value noise ----------
function hash2(ix: number, iz: number, seed: number): number {
  let h = (Math.imul(ix, 374761393) + Math.imul(iz, 668265263) + Math.imul(seed, 2147483647)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
export function valueNoise(x: number, z: number, seed: number): number {
  const ix = Math.floor(x), iz = Math.floor(z);
  const fx = x - ix, fz = z - iz;
  const sx = fx * fx * (3 - 2 * fx), sz = fz * fz * (3 - 2 * fz);
  const a = hash2(ix, iz, seed), b = hash2(ix + 1, iz, seed), c = hash2(ix, iz + 1, seed), d = hash2(ix + 1, iz + 1, seed);
  return a + (b - a) * sx + (c - a) * sz + (a - b - c + d) * sx * sz;
}
export function fbm(x: number, z: number, seed: number, oct = 3): number {
  let amp = 0.5, f = 1, sum = 0, norm = 0;
  for (let i = 0; i < oct; i++) {
    sum += valueNoise(x * f, z * f, seed + i * 17) * amp;
    norm += amp;
    amp *= 0.5;
    f *= 2;
  }
  return sum / norm;
}

// ---------- terrain field ----------
export const WATER_LEVEL = -0.55;
export interface TerrainField {
  readonly extent: number;
  readonly riverPoly: readonly Vec2[];
  readonly riverHalf: number;
  /** Half-width where the carved bed meets WATER_LEVEL (waterline). */
  readonly waterHalf: number;
  readonly roadPolys: readonly (readonly Vec2[])[];
  /** Flat-topped castle hill (decorative). */
  readonly castle: { readonly x: number; readonly z: number; readonly r0: number; readonly r1: number; readonly h: number };
  heightAt(x: number, z: number): number;
  riverDist(x: number, z: number): number;
  roadDist(x: number, z: number): number;
  /** Distance to the nearest road centre-line minus nothing: raw. */
}

export const ROAD_HALF_WIDTH = 2.2;

export function createTerrainField(city: CityGraph): TerrainField {
  const t = city.terrain;
  const extent = city.extent;
  const riverPoly = t.water.length >= 2 ? extendPolyline(smoothPolyline(t.water, 10), extent * 3) : [];
  const roadPolys = t.roads.filter((r) => r.length >= 2).map((r) => smoothPolyline(r, 6));
  const riverHalf = Math.max(2, t.waterWidth / 2);
  const seed = deriveSeed(city.seed, 'hills');
  const riverDist = (x: number, z: number) => (riverPoly.length ? distToPolyline(x, z, riverPoly) : 1e9);
  // castle hill: the free spot (far from every node, the river and the map edge) best placed to overlook the town
  const castle = { x: 0, z: 0, r0: 19, r1: 48, h: 17 };
  {
    let best = -1;
    for (let k = 0; k < 96; k++) {
      const ang = (k / 96) * Math.PI * 2;
      for (const rr of [0.62, 0.78, 0.92]) {
        const x = Math.cos(ang) * extent * rr * 1.08, z = Math.sin(ang) * extent * rr * 1.08;
        let nd = 1e9;
        for (const n of city.nodes) nd = Math.min(nd, Math.hypot(x - n.position.x, z - n.position.z) - nodeRadius(n));
        nd = Math.min(nd, Math.hypot(x - city.depot.x, z - city.depot.z) - 16);
        for (const pk of city.terrain.parks) nd = Math.min(nd, Math.hypot(x - pk.center.x, z - pk.center.z) - pk.radius);
        const rd = riverPoly.length ? distToPolyline(x, z, riverPoly) - riverHalf : 90;
        const score = Math.min(nd, 70) + Math.min(rd, 60) * 0.8 + (z > 0 ? 12 : 0);
        if (nd > 44 && rd > 34 && score > best) {
          best = score;
          castle.x = x;
          castle.z = z;
        }
      }
    }
    if (best < 0) { castle.x = -extent * 0.95; castle.z = extent * 0.4; }
  }
  const roadDist = (x: number, z: number) => {
    let best = 1e9;
    for (const r of roadPolys) best = Math.min(best, distToPolyline(x, z, r));
    return best;
  };
  const heightAt = (x: number, z: number): number => {
    const r = Math.hypot(x, z);
    const hillMask = smoothstep(extent * 1.15, extent * 2.4, r);
    let h = hillMask * (fbm(x * 0.0045, z * 0.0045, seed, 3) * 92 + fbm(x * 0.02, z * 0.02, seed + 5, 2) * 7 - 6);
    // gentle rolling inside the city: tiny, so buildings stay on a plane
    h += (1 - hillMask) * 0.0;
    {
      const dc = Math.hypot(x - castle.x, z - castle.z);
      h += castle.h * (1 - smoothstep(castle.r0, castle.r1, dc));
    }
    if (riverPoly.length) {
      const d = riverDist(x, z);
      const bank = 1 - smoothstep(riverHalf * 0.55, riverHalf + 12, d);
      h = h * (1 - bank * 0.9) - bank * 3.1;
    }
    return h;
  };
  // waterline half-width: bisect carve profile (flat ground assumed)
  let lo = riverHalf * 0.55, hi = riverHalf + 12;
  for (let i = 0; i < 24; i++) {
    const mid = (lo + hi) / 2;
    const carve = -3.1 * (1 - smoothstep(riverHalf * 0.55, riverHalf + 12, mid));
    if (carve < WATER_LEVEL) lo = mid;
    else hi = mid;
  }
  const waterHalf = riverPoly.length ? hi : 0;
  return { extent, riverPoly, riverHalf, waterHalf, roadPolys, castle, heightAt, riverDist, roadDist };
}

// ---------- trees ----------
export interface TreeInst {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly s: number;
  readonly rot: number;
  readonly species: 0 | 1 | 2;
  readonly tint: number;
}

export interface TreeOptions {
  /** Multiplier on counts (quality tier). */
  readonly density: number;
  /** Hard cap. */
  readonly max: number;
  /** Extra exclusion (e.g. the built-up town fabric). Return true to reject a position. */
  readonly exclusion?: (x: number, z: number) => boolean;
}

/** Clearance (world units) trees keep from a node centre = its pick/footprint radius + margin. */
export function treeBlocked(city: CityGraph, field: TerrainField, x: number, z: number, margin = 2.5): boolean {
  for (const n of city.nodes) {
    const r = nodeRadius(n) + margin;
    const dx = x - n.position.x, dz = z - n.position.z;
    if (dx * dx + dz * dz < r * r) return true;
  }
  const dx = x - city.depot.x, dz = z - city.depot.z;
  if (dx * dx + dz * dz < 14 * 14) return true;
  if (field.riverPoly.length && field.riverDist(x, z) < field.waterHalf + 2.5) return true;
  if (field.roadDist(x, z) < ROAD_HALF_WIDTH + 1.2) return true;
  return false;
}

export function scatterTrees(city: CityGraph, field: TerrainField, opts: TreeOptions): TreeInst[] {
  const rng = createRng(deriveSeed(city.seed, 'trees'));
  const out: TreeInst[] = [];
  const push = (x: number, z: number, scale: number, speciesBias: number) => {
    if (out.length >= opts.max) return;
    if (treeBlocked(city, field, x, z)) return;
    if (opts.exclusion?.(x, z)) return;
    const sp = rng.next() < speciesBias ? 1 : rng.next() < 0.22 ? 2 : 0;
    out.push({ x, y: field.heightAt(x, z), z, s: scale * rng.range(0.8, 1.3), rot: rng.range(0, Math.PI * 2), species: sp as 0 | 1 | 2, tint: rng.next() });
  };
  // parks: dense mixed woodland
  for (const p of city.terrain.parks) {
    const n = Math.round(Math.PI * p.radius * p.radius * 0.028 * opts.density);
    for (let i = 0; i < n; i++) {
      const a = rng.range(0, Math.PI * 2), r = Math.sqrt(rng.next()) * p.radius;
      push(p.center.x + Math.cos(a) * r, p.center.z + Math.sin(a) * r, rng.range(0.9, 1.5), 0.25);
    }
  }
  // avenues along roads
  for (const road of field.roadPolys) {
    let acc = 0;
    for (let i = 0; i < road.length - 1; i++) {
      const a = road[i]!, b = road[i + 1]!;
      const len = Math.hypot(b.x - a.x, b.z - a.z);
      if (len < 1e-6) continue;
      const nx = -(b.z - a.z) / len, nz = (b.x - a.x) / len;
      acc += len;
      while (acc > 11 / Math.max(0.4, opts.density)) {
        acc -= 11 / Math.max(0.4, opts.density);
        const t = rng.next();
        const side = rng.chance(0.5) ? 1 : -1;
        const off = ROAD_HALF_WIDTH + 3.2 + rng.range(0, 1.5);
        push(a.x + (b.x - a.x) * t + nx * off * side, a.z + (b.z - a.z) * t + nz * off * side, rng.range(0.7, 1.0), 0.1);
      }
    }
  }
  // riparian strip
  if (field.riverPoly.length) {
    const n = Math.round(field.riverPoly.length * 5 * opts.density);
    for (let i = 0; i < n; i++) {
      const p = field.riverPoly[rng.int(0, field.riverPoly.length - 1)]!;
      const a = rng.range(0, Math.PI * 2), r = field.waterHalf + rng.range(3, 14);
      const x = p.x + Math.cos(a) * r, z = p.z + Math.sin(a) * r;
      if (Math.max(Math.abs(x), Math.abs(z)) < city.extent * 2.6) push(x, z, rng.range(0.9, 1.4), 0.15);
    }
  }
  // distant forest (clustered by noise)
  const forest = Math.round(1100 * opts.density);
  const fseed = deriveSeed(city.seed, 'forest');
  for (let i = 0, tries = 0; i < forest && tries < forest * 6; tries++) {
    const a = rng.range(0, Math.PI * 2);
    const r = city.extent * rng.range(0.82, 2.3);
    const x = Math.cos(a) * r, z = Math.sin(a) * r;
    if (fbm(x * 0.012, z * 0.012, fseed, 2) < 0.5) continue;
    i++;
    push(x, z, rng.range(1.1, 2.0), 0.55);
  }
  return out;
}

// ---------- district lots ----------
export interface Lot {
  readonly x: number;
  readonly z: number;
  readonly w: number;
  readonly d: number;
  readonly h: number;
  /** Optional upper tier. */
  readonly tierH: number;
  readonly tone: number;
}
export interface DistrictLayout {
  readonly cell: number;
  readonly streetFrac: number;
  readonly lots: readonly Lot[];
  readonly lamps: readonly Vec2[];
}

export function districtLayout(node: CityNode, citySeed: number): DistrictLayout {
  const rng = createRng(deriveSeed(citySeed, `dist:${node.id}`));
  const R = nodeRadius(node) * 0.92;
  const cell = 3.6;
  const streetFrac = 0.26;
  const bw = cell * (1 - streetFrac);
  const lots: Lot[] = [];
  const lamps: Vec2[] = [];
  const pop = Math.max(0.35, Math.min(1.7, Math.sqrt(Math.max(1, node.population) / 9000)));
  const half = Math.ceil(R / cell);
  for (let i = -half; i <= half; i++) {
    for (let j = -half; j <= half; j++) {
      const cx = node.position.x + i * cell, cz = node.position.z + j * cell;
      const dr = Math.hypot(i * cell, j * cell);
      if (dr > R) continue;
      if (rng.chance(0.07 + 0.25 * (dr / R) ** 3)) continue; // courtyards / parks
      const core = 1 - dr / R;
      const base = 0.9 + rng.range(0, 1.8);
      const h = base + core * core * rng.range(6, 18) * pop + (rng.chance(0.08 * core) ? rng.range(5, 9) : 0);
      const w = bw * rng.range(0.72, 1.0), d = bw * rng.range(0.72, 1.0);
      lots.push({ x: cx, z: cz, w, d, h, tierH: h > 7 ? h * rng.range(0.18, 0.34) : 0, tone: rng.next() });
      if ((i + j) % 2 === 0 && dr < R - cell) lamps.push({ x: cx + cell / 2, z: cz + cell / 2 });
    }
  }
  return { cell, streetFrac, lots, lamps };
}
