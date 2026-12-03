/**
 * Town fabric planner (pure, deterministic, no THREE / DOM): a dense European-style town around and between the
 * 53 infrastructure nodes. Output is plain data (buildings, paving quads, lamps, trees, bridges, quays, landmarks)
 * that `build.ts` turns into a handful of instanced / merged meshes.
 *
 * Layout: a curvilinear street grid that hugs the river (grid lines parallel to the river near it, relaxing to a
 * straight grid far away), irregular block depths and widths, embankment roads with stone quays, arch bridges,
 * a market square with a fountain around every district node (the district cores), landmarks, pocket parks.
 */
import { createRng, deriveSeed, type CityGraph, type Vec2 } from '../../contracts';
import { ROAD_HALF_WIDTH, nodeRadius, smoothstep, valueNoise, type TerrainField, type TreeInst } from '../layout';

export const DEBUG: Record<string, number> = {};
const dbg = (k: string): false => { DEBUG[k] = (DEBUG[k] ?? 0) + 1; return false; };
export const NEUTRAL_DIST = 31;
export const MAX_DIST = 32;

export const WALL_PALETTE: readonly number[] = [
  0xf6dfae, 0xeab365, 0xf2a58b, 0x9dd3e6, 0xa6dcbe, 0xfbe17c, 0xf7bf95, 0xef9588, 0xdb8f6e, 0x8fd6d1, 0xf3ead2, 0xe7c79a,
];
export const ROOF_PALETTE: readonly number[] = [
  0xcf5a33, 0xdc7640, 0xc04c30, 0xcf5a33, 0xdc7640, 0xb85236, 0xe08a4c, 0x7f8c9a, 0x93a0ab, 0x63b9a3,
];
export const AWNING_PALETTE: readonly number[] = [0xff5e62, 0x1fc2c9, 0xff9a3c, 0xffc94a, 0x6fd9a6, 0xfff0d2];

export type RoofKind = 'gable' | 'hip' | 'mansard' | 'flat' | 'spire';
export const STYLE = { plain: 0, balcony: 1, shop: 2, timber: 3, stone: 4, modern: 5, church: 6, civic: 7 } as const;

export interface Bldg {
  x: number; z: number; yaw: number;
  w: number; d: number; h: number; y0: number;
  roof: RoofKind; roofH: number; roofTurn: boolean;
  wall: number; roofCol: number; style: number; floors: number;
  dist: number; seed: number; awning: number;
  /** Wall colour override (hex) for landmarks, or -1. */
  wallHex: number; roofHex: number;
}

export interface PaveQuad { p: [Vec2, Vec2, Vec2, Vec2]; y: number; kind: number; tint: number }
export interface PaveDisk { x: number; z: number; r: number; y: number; kind: number }
export interface Curb { a: Vec2; b: Vec2; n: Vec2; y0: number; y1: number }
export interface Lamp { x: number; z: number; dist: number }
export interface BridgePlan { a: Vec2; b: Vec2; width: number; dist: number }
export interface QuaySide { wall: Vec2[]; edge: Vec2[]; side: 1 | -1 }
export interface Plaza { x: number; z: number; r: number; dist: number; id: string }
export interface Fountain { x: number; z: number }
export interface Clock { x: number; y: number; z: number; yaw: number; r: number }
export interface Stall { x: number; z: number; yaw: number; color: number; y: number }
export interface Landmark { kind: 'stadium' | 'station' | 'castle'; x: number; z: number; yaw: number; a: number; b: number; y0: number }
export interface BoatSpec { a: number; speed: number; lane: number; kind: number; phase: number }

export interface PlanOpts {
  lotScale: number;
  radiusScale: number;
  treeMax: number;
  lampStep: number;
  markings: boolean;
  boats: number;
}

export interface FabricPlan {
  bldgs: Bldg[];
  quads: PaveQuad[];
  disks: PaveDisk[];
  curbs: Curb[];
  lamps: Lamp[];
  trees: TreeInst[];
  bridges: BridgePlan[];
  quays: QuaySide[];
  plazas: Plaza[];
  fountains: Fountain[];
  clocks: Clock[];
  stalls: Stall[];
  landmarks: Landmark[];
  boats: BoatSpec[];
  trafficRoutes: Vec2[][];
  /** District nodes in uDist index order. */
  districts: { id: string; x: number; z: number }[];
  built(x: number, z: number): boolean;
  /** Boat placement on the river: position + heading for river coordinate `a` and lateral lane offset. */
  riverAt(a: number, lane: number, out: { x: number; z: number; heading: number }): void;
  riverRange: number;
  stats: { cells: number; lots: number };
}

interface Obb { x: number; z: number; hx: number; hz: number; c: number; s: number; r: number }

const obbOf = (x: number, z: number, yaw: number, w: number, d: number): Obb => ({ x, z, hx: w / 2, hz: d / 2, c: Math.cos(yaw), s: Math.sin(yaw), r: Math.hypot(w, d) / 2 });

function obbOverlap(A: Obb, B: Obb, margin = -0.18): boolean {
  const dx = B.x - A.x, dz = B.z - A.z;
  if (dx * dx + dz * dz > (A.r + B.r + margin) * (A.r + B.r + margin)) return false;
  // axes: A.x = (c,-s), A.z = (s,c)
  const ax = [[A.c, -A.s], [A.s, A.c]] as const;
  const bx = [[B.c, -B.s], [B.s, B.c]] as const;
  const test = (nx: number, nz: number): boolean => {
    const ra = A.hx * Math.abs(ax[0][0] * nx + ax[0][1] * nz) + A.hz * Math.abs(ax[1][0] * nx + ax[1][1] * nz);
    const rb = B.hx * Math.abs(bx[0][0] * nx + bx[0][1] * nz) + B.hz * Math.abs(bx[1][0] * nx + bx[1][1] * nz);
    return Math.abs(dx * nx + dz * nz) > ra + rb + margin;
  };
  if (test(ax[0][0], ax[0][1]) || test(ax[1][0], ax[1][1]) || test(bx[0][0], bx[0][1]) || test(bx[1][0], bx[1][1])) return false;
  return true;
}

class Occ {
  private readonly map = new Map<number, Obb[]>();
  private static readonly CELL = 16;
  private static key(ix: number, iz: number): number { return (ix + 256) * 1024 + (iz + 256); }
  hits(o: Obb, margin = -0.18): boolean {
    const C = Occ.CELL;
    const x0 = Math.floor((o.x - o.r) / C), x1 = Math.floor((o.x + o.r) / C), z0 = Math.floor((o.z - o.r) / C), z1 = Math.floor((o.z + o.r) / C);
    for (let ix = x0; ix <= x1; ix++) for (let iz = z0; iz <= z1; iz++) {
      const l = this.map.get(Occ.key(ix, iz));
      if (l) for (const b of l) if (obbOverlap(o, b, margin)) return true;
    }
    return false;
  }
  add(o: Obb): void {
    const C = Occ.CELL;
    const x0 = Math.floor((o.x - o.r) / C), x1 = Math.floor((o.x + o.r) / C), z0 = Math.floor((o.z - o.r) / C), z1 = Math.floor((o.z + o.r) / C);
    for (let ix = x0; ix <= x1; ix++) for (let iz = z0; iz <= z1; iz++) {
      const k = Occ.key(ix, iz);
      let l = this.map.get(k);
      if (!l) { l = []; this.map.set(k, l); }
      l.push(o);
    }
  }
}

const sub = (a: Vec2, b: Vec2): Vec2 => ({ x: a.x - b.x, z: a.z - b.z });
const len = (a: Vec2): number => Math.hypot(a.x, a.z);
const unit = (a: Vec2): Vec2 => { const l = len(a) || 1; return { x: a.x / l, z: a.z / l }; };
const lerp2 = (a: Vec2, b: Vec2, t: number): Vec2 => ({ x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t });

function area2(p: readonly Vec2[]): number {
  let s = 0;
  for (let i = 0; i < p.length; i++) { const a = p[i]!, b = p[(i + 1) % p.length]!; s += a.x * b.z - b.x * a.z; }
  return s;
}
/** Inward unit normal of edge a->b for a polygon whose signed area has sign `sgn`. */
function inN(a: Vec2, b: Vec2, sgn: number): Vec2 {
  const t = unit(sub(b, a));
  return sgn > 0 ? { x: -t.z, z: t.x } : { x: t.z, z: -t.x };
}
function insetPoly(P: readonly Vec2[], d: number, sgn: number): Vec2[] {
  const n = P.length;
  const out: Vec2[] = [];
  for (let i = 0; i < n; i++) {
    const n1 = inN(P[(i + n - 1) % n]!, P[i]!, sgn), n2 = inN(P[i]!, P[(i + 1) % n]!, sgn);
    const k = d / Math.max(0.35, 1 + n1.x * n2.x + n1.z * n2.z);
    out.push({ x: P[i]!.x + (n1.x + n2.x) * k, z: P[i]!.z + (n1.z + n2.z) * k });
  }
  return out;
}
function pointInQuad(p: Vec2, q: readonly Vec2[]): boolean {
  let pos = 0, neg = 0;
  for (let i = 0; i < q.length; i++) {
    const a = q[i]!, b = q[(i + 1) % q.length]!;
    const c = (b.x - a.x) * (p.z - a.z) - (b.z - a.z) * (p.x - a.x);
    if (c > 0) pos++; else if (c < 0) neg++;
    if (pos && neg) return false;
  }
  return true;
}

export function planFabric(city: CityGraph, field: TerrainField, o: PlanOpts): FabricPlan {
  const seed = city.seed;
  const E = city.extent;
  const W = field.waterHalf;
  const parks = city.terrain.parks;

  // ---------- river frame: a = along the river, b = across ----------
  let rp: readonly Vec2[] = field.riverPoly;
  if (rp.length < 2) rp = [{ x: -E * 3, z: 0 }, { x: E * 3, z: 0 }];
  let minX = 1e9, maxX = -1e9, minZ = 1e9, maxZ = -1e9;
  for (const p of rp) { minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x); minZ = Math.min(minZ, p.z); maxZ = Math.max(maxZ, p.z); }
  const horizontal = maxX - minX >= maxZ - minZ;
  const pairs = rp.map((p) => (horizontal ? { a: p.x, b: p.z } : { a: p.z, b: p.x })).sort((p, q) => p.a - q.a);
  const RA = pairs.map((p) => p.a), RB = pairs.map((p) => p.b);
  const rbAt = (a: number): number => {
    if (a <= RA[0]!) return RB[0]!;
    if (a >= RA[RA.length - 1]!) return RB[RB.length - 1]!;
    let lo = 0, hi = RA.length - 1;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (RA[m]! <= a) lo = m; else hi = m; }
    const t = (a - RA[lo]!) / (RA[hi]! - RA[lo]! || 1);
    return RB[lo]! + (RB[hi]! - RB[lo]!) * t;
  };
  const slopeAt = (a: number): number => (rbAt(a + 1.5) - rbAt(a - 1.5)) / 3;
  let rm = 0, rmN = 0;
  for (let i = 0; i < RA.length; i++) if (Math.abs(RA[i]!) <= E) { rm += RB[i]!; rmN++; }
  rm = rmN ? rm / rmN : 0;
  const toW = (a: number, b: number): Vec2 => (horizontal ? { x: a, z: b } : { x: b, z: a });

  const nSeedA = deriveSeed(seed, 'fabric:warpA') % 997, nSeedB = deriveSeed(seed, 'fabric:warpB') % 997;
  const L0 = 70, L1 = 190;
  const map = (u: number, v: number): Vec2 => {
    const dev = rbAt(u) - rm;
    const av = 1 - smoothstep(L0, L1, Math.abs(v));
    let a = u, b = v + rm + dev * av;
    const nw = smoothstep(55, 120, Math.abs(v));
    if (nw > 0) {
      a += (valueNoise(u * 0.0105 + 3.1, v * 0.0105, nSeedA) - 0.5) * 11 * nw;
      b += (valueNoise(u * 0.0105, v * 0.0105 + 8.3, nSeedB) - 0.5) * 11 * nw;
    }
    return toW(a, b);
  };

  const V0 = (W + 1.5) * 1.16 + 2.0;
  const rngL = createRng(deriveSeed(seed, 'fabric:lines'));
  const us: number[] = [];
  { let u = -320 + rngL.range(0, 20); us.push(u); while (u < 320) { u += rngL.range(22, 30); us.push(u); } }
  const mkRows = (sgn: 1 | -1): number[] => {
    const arr = [sgn * V0];
    let v = V0, first = true;
    while (v < 330) { v += first ? rngL.range(18.5, 20.5) : rngL.range(21, 28); first = false; arr.push(sgn * v); }
    return arr;
  };
  const vPos = mkRows(1), vNeg = mkRows(-1);

  // ---------- city outline ----------
  const Rbase = 252 * o.radiusScale * (E / 200 > 0.7 ? 1 : 0.8) * Math.max(0.6, Math.min(1.6, E / 200));
  const outline = (x: number, z: number): number => {
    const th = Math.atan2(z, x);
    return Rbase * (0.9 + 0.2 * valueNoise(Math.cos(th) * 1.7 + 11, Math.sin(th) * 1.7 + 5, deriveSeed(seed, 'fabric:outline') % 991));
  };

  // ---------- exclusion discs ----------
  const circles: { x: number; z: number; r: number }[] = [];
  for (const n of city.nodes) {
    if (n.kind === 'district') continue;
    circles.push({ x: n.position.x, z: n.position.z, r: Math.max(nodeRadius(n) * 1.02, 4) + 3.2 });
  }
  circles.push({ x: city.depot.x, z: city.depot.z, r: 17 });
  const castle = field.castle;
  circles.push({ x: castle.x, z: castle.z, r: castle.r0 + 6 });
  for (const p of parks) circles.push({ x: p.center.x, z: p.center.z, r: p.radius * 0.92 });
  const hitCircles = (b: Obb): boolean => {
    for (const c of circles) {
      const dx = c.x - b.x, dz = c.z - b.z;
      if (dx * dx + dz * dz > (c.r + b.r) * (c.r + b.r)) continue;
      // circle centre in box space
      const lx = dx * b.c - dz * b.s, lz = dx * b.s + dz * b.c;
      const cx = Math.max(-b.hx, Math.min(b.hx, lx)), cz = Math.max(-b.hz, Math.min(b.hz, lz));
      if ((lx - cx) * (lx - cx) + (lz - cz) * (lz - cz) < c.r * c.r) return true;
    }
    return false;
  };
  const inCircle = (x: number, z: number, pad = 0): boolean => {
    for (const c of circles) { const dx = x - c.x, dz = z - c.z; if (dx * dx + dz * dz < (c.r + pad) * (c.r + pad)) return true; }
    return false;
  };
  const inPark = (x: number, z: number, pad = 0.95): boolean => {
    for (const p of parks) { if (Math.hypot(x - p.center.x, z - p.center.z) < p.radius * pad) return true; }
    return false;
  };

  const occ = new Occ();
  const bldgs: Bldg[] = [];
  const quads: PaveQuad[] = [];
  const disks: PaveDisk[] = [];
  const curbs: Curb[] = [];
  const lamps: Lamp[] = [];
  const trees: TreeInst[] = [];
  const clocks: Clock[] = [];
  const stalls: Stall[] = [];
  const landmarks: Landmark[] = [];
  const plazas: Plaza[] = [];
  const fountains: Fountain[] = [];

  const districts = city.nodes.filter((n) => n.kind === 'district').map((n) => ({ id: n.id, x: n.position.x, z: n.position.z }));
  const distOf = (x: number, z: number): number => {
    let best = 1e18, bi = NEUTRAL_DIST;
    for (let i = 0; i < districts.length && i < NEUTRAL_DIST; i++) {
      const d = districts[i]!;
      const dd = (d.x - x) * (d.x - x) + (d.z - z) * (d.z - z);
      if (dd < best) { best = dd; bi = i; }
    }
    return bi;
  };

  const treeRng = createRng(deriveSeed(seed, 'fabric:trees'));
  const addTree = (x: number, z: number, s: number, species: 0 | 1 | 2, y = 0.13): void => {
    if (trees.length >= o.treeMax) return;
    trees.push({ x, y, z, s, rot: treeRng.range(0, 6.28), species, tint: treeRng.next() });
  };

  const placeable = (b: Obb): boolean => {
    if (hitCircles(b)) return dbg('circle');
    const pts: [number, number][] = [[b.x, b.z], [b.x + b.c * b.hx + b.s * b.hz, b.z - b.s * b.hx + b.c * b.hz], [b.x - b.c * b.hx + b.s * b.hz, b.z + b.s * b.hx + b.c * b.hz], [b.x + b.c * b.hx - b.s * b.hz, b.z - b.s * b.hx - b.c * b.hz], [b.x - b.c * b.hx - b.s * b.hz, b.z + b.s * b.hx - b.c * b.hz]];
    for (const [px, pz] of pts) {
      if (field.roadDist(px, pz) < ROAD_HALF_WIDTH + 1.5) return dbg('road');
      if (field.riverDist(px, pz) < W + 3.2) return dbg('river');
      if (field.heightAt(px, pz) > 1.1) return dbg('height');
      if (Math.abs(px) > E * 1.5 || Math.abs(pz) > E * 1.5) return dbg('edge');
    }
    return occ.hits(b) ? dbg('occ') : true;
  };

  const mkB = (p: Partial<Bldg> & { x: number; z: number; yaw: number; w: number; d: number; h: number }): Bldg => ({
    y0: 0, roof: 'gable', roofH: 2, roofTurn: false, wall: 0, roofCol: 0, style: 0, floors: 3, dist: NEUTRAL_DIST, seed: 0, awning: -1, wallHex: -1, roofHex: -1, ...p,
  });

  // ---------- cells ----------
  interface Cell { P: Vec2[]; c: Vec2; sgn: number; side: 1 | -1; k: number; i: number; rho: number; park: boolean; pocket: boolean }
  const cells: Cell[] = [];
  {
    const cache = new Map<string, Vec2>();
    const corner = (side: 1 | -1, k: number, i: number): Vec2 => {
      const key = `${side}:${k}:${i}`;
      let c = cache.get(key);
      if (!c) { c = map(us[i]!, (side > 0 ? vPos : vNeg)[k]!); cache.set(key, c); }
      return c;
    };
    for (const side of [1, -1] as const) {
      const vs = side > 0 ? vPos : vNeg;
      for (let k = 0; k < vs.length - 1; k++) {
        for (let i = 0; i < us.length - 1; i++) {
          const P = [corner(side, k, i), corner(side, k, i + 1), corner(side, k + 1, i + 1), corner(side, k + 1, i)];
          const c = { x: (P[0]!.x + P[1]!.x + P[2]!.x + P[3]!.x) / 4, z: (P[0]!.z + P[1]!.z + P[2]!.z + P[3]!.z) / 4 };
          const rc = outline(c.x, c.z);
          const r = Math.hypot(c.x, c.z);
          if (r > rc) continue;
          let hmax = -9;
          for (const q of P) hmax = Math.max(hmax, field.heightAt(q.x, q.z));
          hmax = Math.max(hmax, field.heightAt(c.x, c.z));
          if (hmax > 1.2) continue;
          if (P.some((q) => field.riverDist(q.x, q.z) < W + 0.5)) continue;
          const sgn = Math.sign(area2(P)) || 1;
          cells.push({ P, c, sgn, side, k, i, rho: r / rc, park: inPark(c.x, c.z), pocket: false });
        }
      }
    }
  }
  const cellRng = (cl: Cell) => createRng(deriveSeed(seed, `fc:${cl.side}:${cl.k}:${cl.i}`));

  // ---------- plazas + district cores ----------
  const RP = 9.2;
  const plazaRng = createRng(deriveSeed(seed, 'fabric:plaza'));
  districts.forEach((d, di) => {
    plazas.push({ x: d.x, z: d.z, r: RP, dist: di, id: d.id });
    fountains.push({ x: d.x, z: d.z });
    disks.push({ x: d.x, z: d.z, r: RP + 0.5, y: 0.15, kind: 3 });
    circles.push({ x: d.x, z: d.z, r: RP + 0.6 });
  });

  const addBldg = (b: Bldg): boolean => {
    const ob = obbOf(b.x, b.z, b.yaw, b.w, b.d);
    occ.add(ob);
    bldgs.push(b);
    return true;
  };

  // landmarks first (they claim space), ring frontages second
  const byDist = (fn: (d: { x: number; z: number; id: string }) => number) => [...districts].sort((p, q) => fn(p) - fn(q));
  const hallD = byDist((d) => Math.hypot(d.x, d.z))[0];
  const riverSorted = byDist((d) => field.riverDist(d.x, d.z));
  const cathD = riverSorted.find((d) => d !== hallD);
  const chapelD = byDist((d) => -Math.hypot(d.x - (cathD?.x ?? 0), d.z - (cathD?.z ?? 0))).find((d) => d !== hallD && d !== cathD);

  const addSpireTower = (x: number, z: number, yaw: number, w: number, h: number, spireH: number, dist: number, roofHex: number, clockFace: boolean, y0 = 0): void => {
    addBldg(mkB({ x, z, yaw, w, d: w, h, y0, roof: 'spire', roofH: spireH, wall: 10, style: STYLE.church, floors: 6, dist, wallHex: 0xeadfc6, roofHex }));
    if (clockFace) {
      const cy = y0 + h - 2.4;
      for (let k = 0; k < 4; k++) {
        const a = yaw + (k * Math.PI) / 2;
        clocks.push({ x: x + Math.sin(a) * (w / 2 + 0.06), y: cy, z: z + Math.cos(a) * (w / 2 + 0.06), yaw: a, r: Math.min(1.15, w * 0.3) });
      }
    }
  };
  const facing = (x: number, z: number, cx: number, cz: number): number => Math.atan2(cx - x, cz - z);
  const polar = (cx: number, cz: number, ang: number, r: number): Vec2 => ({ x: cx + Math.cos(ang) * r, z: cz + Math.sin(ang) * r });

  const bestAngle = (d: { x: number; z: number }, rad: number, halfW: number, halfD: number): number | null => {
    let bestA: number | null = null, bestS = -1;
    for (let k = 0; k < 24; k++) {
      const ang = (k / 24) * Math.PI * 2 + plazaRng.range(0, 0.2);
      const c = polar(d.x, d.z, ang, rad);
      const ob = obbOf(c.x, c.z, facing(c.x, c.z, d.x, d.z), halfW * 2, halfD * 2);
      if (!placeable(ob)) continue;
      const sc = Math.min(field.riverDist(c.x, c.z), 60) + plazaRng.range(0, 12);
      if (sc > bestS) { bestS = sc; bestA = ang; }
    }
    return bestA;
  };

  if (hallD) {
    const di = districts.indexOf(hallD);
    const rad = RP + 0.9 + 4.6;
    const ang = bestAngle(hallD, rad, 10.5, 4.6);
    if (ang !== null) {
      const c = polar(hallD.x, hallD.z, ang, rad);
      const yaw = facing(c.x, c.z, hallD.x, hallD.z);
      addBldg(mkB({ x: c.x, z: c.z, yaw, w: 21, d: 9.2, h: 10.6, roof: 'hip', roofH: 3.6, wall: 10, style: STYLE.civic, floors: 6, dist: di, wallHex: 0xf3dcae, roofHex: 0x5dbfa9 }));
      const tx = c.x + Math.sin(yaw) * 1.0, tz = c.z + Math.cos(yaw) * 1.0;
      addSpireTower(tx, tz, yaw, 4.6, 19.5, 8.5, di, 0x5dbfa9, true);
    }
  }
  if (cathD) {
    const di = districts.indexOf(cathD);
    const rad = RP + 0.9 + 12.5;
    const ang = bestAngle(cathD, rad, 6, 12.5);
    if (ang !== null) {
      const c = polar(cathD.x, cathD.z, ang, rad);
      const yaw = facing(c.x, c.z, cathD.x, cathD.z);
      const fx = Math.sin(yaw), fz = Math.cos(yaw); // towards the plaza (front)
      const rx = Math.cos(yaw), rz = -Math.sin(yaw); // local +x
      addBldg(mkB({ x: c.x - fx * 1.2, z: c.z - fz * 1.2, yaw, w: 9.2, d: 21, h: 12, roof: 'gable', roofH: 5, roofTurn: true, wall: 10, style: STYLE.church, floors: 5, dist: di, wallHex: 0xefe2c4, roofHex: 0x6fa7b8 }));
      addBldg(mkB({ x: c.x - fx * 1.5, z: c.z - fz * 1.5, yaw, w: 19, d: 6.4, h: 11, roof: 'gable', roofH: 4.4, roofTurn: false, wall: 10, style: STYLE.church, floors: 5, dist: di, wallHex: 0xefe2c4, roofHex: 0x6fa7b8 }));
      for (const sgn of [-1, 1]) addSpireTower(c.x + fx * 8.6 + rx * 3.5 * sgn, c.z + fz * 8.6 + rz * 3.5 * sgn, yaw, 3.7, 20, 13.5, di, 0x4fc2ae, false);
      addSpireTower(c.x - fx * 1.5, c.z - fz * 1.5, yaw, 3.0, 13.5, 9.5, di, 0x4fc2ae, false);
    }
  }
  if (chapelD) {
    const di = districts.indexOf(chapelD);
    const rad = RP + 0.9 + 8.2;
    const ang = bestAngle(chapelD, rad, 4.4, 8.2);
    if (ang !== null) {
      const c = polar(chapelD.x, chapelD.z, ang, rad);
      const yaw = facing(c.x, c.z, chapelD.x, chapelD.z);
      const fx = Math.sin(yaw), fz = Math.cos(yaw);
      addBldg(mkB({ x: c.x - fx * 0.5, z: c.z - fz * 0.5, yaw, w: 7.4, d: 14.5, h: 8.4, roof: 'gable', roofH: 3.4, roofTurn: true, wall: 10, style: STYLE.church, floors: 4, dist: di, wallHex: 0xf0d9b0, roofHex: 0xc9552f }));
      addSpireTower(c.x + fx * 5.4, c.z + fz * 5.4, yaw, 3.5, 15, 8.8, di, 0xc9552f, true);
    }
  }

  // castle on the hill
  {
    const cy0 = castle.h;
    const cx = castle.x, cz = castle.z;
    const yaw = facing(cx, cz, 0, 0); // gate faces the town
    const f = { x: Math.sin(yaw), z: Math.cos(yaw) }, r = { x: Math.cos(yaw), z: -Math.sin(yaw) };
    const at = (lx: number, lz: number): Vec2 => ({ x: cx + r.x * lx + f.x * lz, z: cz + r.z * lx + f.z * lz });
    const di = distOf(cx, cz);
    const stone = 0xe7d3a8;
    const keep = at(0, -2);
    addBldg(mkB({ x: keep.x, z: keep.z, yaw, w: 10, d: 10, h: 14, y0: cy0, roof: 'hip', roofH: 6.5, wall: 11, style: STYLE.stone, floors: 5, dist: NEUTRAL_DIST, wallHex: stone, roofHex: 0xb84a30 }));
    for (const [lx, lz] of [[-14, -10], [14, -10], [-14, 11], [14, 11]] as const) {
      const p = at(lx, lz);
      addBldg(mkB({ x: p.x, z: p.z, yaw, w: 5.4, d: 5.4, h: 11, y0: cy0, roof: 'spire', roofH: 7, wall: 11, style: STYLE.stone, floors: 4, dist: NEUTRAL_DIST, wallHex: stone, roofHex: 0xc9552f }));
    }
    const wall = (lx: number, lz: number, w: number, d: number): void => {
      const p = at(lx, lz);
      addBldg(mkB({ x: p.x, z: p.z, yaw, w, d, h: 6, y0: cy0, roof: 'flat', roofH: 0.9, wall: 11, style: STYLE.stone, floors: 3, dist: NEUTRAL_DIST, wallHex: stone, roofHex: 0xcdbd9c }));
    };
    wall(0, -10, 23, 1.9); wall(0, 11, 9.5, 1.9); wall(-14, 0.5, 1.9, 17); wall(14, 0.5, 1.9, 17);
    wall(-8.2, 11, 5.6, 1.9); wall(8.2, 11, 5.6, 1.9);
    const gate = at(0, 11);
    addBldg(mkB({ x: gate.x, z: gate.z, yaw, w: 5, d: 3.4, h: 9, y0: cy0, roof: 'hip', roofH: 3.4, wall: 11, style: STYLE.stone, floors: 3, dist: NEUTRAL_DIST, wallHex: stone, roofHex: 0xb84a30 }));
    landmarks.push({ kind: 'castle', x: cx, z: cz, yaw, a: 36, b: 30, y0: cy0 });
    void di;
  }

  // stadium + station
  const orderRng = createRng(deriveSeed(seed, 'fabric:landmarks'));
  const placeInCells = (kind: 'stadium' | 'station', w: number, d: number, rhoMin: number, rhoMax: number): void => {
    const cand = orderRng.shuffle(cells.filter((c) => !c.park && c.rho > rhoMin && c.rho < rhoMax));
    for (const cl of cand) {
      const e = sub(cl.P[1]!, cl.P[0]!);
      const yaw = Math.atan2(-e.z, e.x) + Math.PI / 2 * 0; // local x along u
      // local x along the cell's u-edge; yaw maps local +z to world forward
      const yawF = Math.atan2(unit(sub(cl.P[3]!, cl.P[0]!)).x, unit(sub(cl.P[3]!, cl.P[0]!)).z);
      void yaw;
      const ob = obbOf(cl.c.x, cl.c.z, yawF, w, d);
      if (!placeable(ob)) continue;
      occ.add(ob);
      cl.pocket = true; // no ordinary lots / courtyard here
      landmarks.push({ kind, x: cl.c.x, z: cl.c.z, yaw: yawF, a: w, b: d, y0: 0 });
      if (kind === 'station') {
        const f = { x: Math.sin(yawF), z: Math.cos(yawF) };
        const dd = distOf(cl.c.x, cl.c.z);
        addBldg(mkB({ x: cl.c.x + f.x * d * 0.22, z: cl.c.z + f.z * d * 0.22, yaw: yawF, w: w * 0.86, d: d * 0.34, h: 8, roof: 'gable', roofH: 3, wall: 10, style: STYLE.civic, floors: 4, dist: dd, wallHex: 0xf2dcb0, roofHex: 0x5dbfa9 }));
        const tp = { x: cl.c.x + f.x * d * 0.22 + Math.cos(yawF) * w * 0.3, z: cl.c.z + f.z * d * 0.22 - Math.sin(yawF) * w * 0.3 };
        addSpireTower(tp.x, tp.z, yawF, 4, 16, 6, dd, 0xc9552f, true);
      }
      return;
    }
  };
  placeInCells('stadium', 34, 26, 0.55, 0.93);
  placeInCells('station', 30, 15, 0.3, 0.7);

  // pocket parks / squares
  {
    const cand = orderRng.shuffle(cells.filter((c) => !c.park && !c.pocket && c.rho < 0.8 && c.rho > 0.12));
    let made = 0;
    for (const cl of cand) {
      if (made >= 4) break;
      const e0 = sub(cl.P[1]!, cl.P[0]!), e1 = sub(cl.P[3]!, cl.P[0]!);
      const yawF = Math.atan2(unit(e1).x, unit(e1).z);
      const ob = obbOf(cl.c.x, cl.c.z, yawF, len(e0) - 2, len(e1) - 2);
      if (!placeable(ob)) continue;
      occ.add(ob);
      cl.pocket = true;
      made++;
      const Q = insetPoly(cl.P, 1.8, cl.sgn);
      quads.push({ p: [Q[0]!, Q[1]!, Q[2]!, Q[3]!], y: 0.13, kind: 3, tint: orderRng.next() });
      fountains.push({ x: cl.c.x, z: cl.c.z });
      // ring of trees around a fountain, lawn corners
      const nT = 9;
      for (let t = 0; t < nT; t++) {
        const a = (t / nT) * Math.PI * 2 + 0.3;
        const rr = Math.min(len(e0), len(e1)) * 0.3;
        addTree(cl.c.x + Math.cos(a) * rr, cl.c.z + Math.sin(a) * rr, orderRng.range(0.85, 1.2), orderRng.chance(0.8) ? 0 : 2, 0.14);
      }
      for (let t = 0; t < 4; t++) stalls.push({ x: cl.c.x + Math.cos(t * 1.57 + 0.8) * 4.2, z: cl.c.z + Math.sin(t * 1.57 + 0.8) * 4.2, yaw: t * 1.57, color: orderRng.int(0, AWNING_PALETTE.length - 1), y: 0.14 });
    }
  }

  // ---------- plaza frontage rings ----------
  plazas.forEach((pz) => {
    const rng = createRng(deriveSeed(seed, `fabric:ring:${pz.id}`));
    const N = Math.max(8, Math.round((Math.PI * 2 * (RP + 4.4)) / 6.4 / Math.max(0.8, o.lotScale * 0.82)));
    const off = rng.range(0, Math.PI * 2);
    for (let k = 0; k < N; k++) {
      const ang = off + (k / N) * Math.PI * 2;
      const rad = RP + 0.9 + 3.6;
      const c = polar(pz.x, pz.z, ang, rad);
      const w = ((Math.PI * 2 * rad) / N) * 0.98;
      const yaw = facing(c.x, c.z, pz.x, pz.z);
      const ob = obbOf(c.x, c.z, yaw, w, 7.2);
      if (rng.chance(0.14) || !placeable(ob)) continue;
      const fl = rng.int(4, 6);
      const style = rng.chance(0.5) ? STYLE.shop : rng.chance(0.5) ? STYLE.balcony : STYLE.plain;
      addBldg(mkB({
        x: c.x, z: c.z, yaw, w, d: 7.2, h: 2 + (fl - 1) * 1.5, roof: rng.chance(0.55) ? 'mansard' : 'hip', roofH: rng.range(1.8, 2.6),
        wall: rng.int(0, WALL_PALETTE.length - 1), roofCol: rng.int(0, ROOF_PALETTE.length - 1), style, floors: fl, dist: pz.dist, seed: rng.next() * 50,
        awning: style === STYLE.shop && rng.chance(0.8) ? rng.int(0, AWNING_PALETTE.length - 1) : -1,
      }));
    }
    for (let k = 0; k < 5; k++) {
      const ang = (k / 5) * Math.PI * 2 + 0.4 + off;
      const p = polar(pz.x, pz.z, ang, RP - 2.2);
      addTree(p.x, p.z, 0.8 + rng.next() * 0.3, 0, 0.16);
    }
    for (let k = 0; k < 4; k++) {
      const ang = (k / 4) * Math.PI * 2 + 1.0 + off;
      const p = polar(pz.x, pz.z, ang, 5.2);
      stalls.push({ x: p.x, z: p.z, yaw: ang + Math.PI / 2, color: rng.int(0, AWNING_PALETTE.length - 1), y: 0.16 });
    }
  });

  // ---------- blocks ----------
  const markThin: PaveQuad[] = [];
  let lotCount = 0;
  const zoneOf = (rho: number) => (rho < 0.34 ? 0 : rho < 0.74 ? 1 : rho < 0.88 ? 2 : 3);

  const fillEdge = (cl: Cell, A: Vec2, B: Vec2, nIn: Vec2, s0: number, s1: number, depth: number, rng: ReturnType<typeof createRng>, prev: { wall: number }): void => {
    const L = len(sub(B, A));
    const Lr = s1 - s0;
    if (Lr < 2.8) { dbg('shortedge'); return; }
    const zone = zoneOf(cl.rho);
    const wr: [number, number] = zone === 0 ? [3.4, 5.4] : zone === 1 ? [3.4, 5.6] : zone === 2 ? [4.2, 6.4] : [5.8, 8.2];
    const avg = ((wr[0] + wr[1]) / 2) * o.lotScale;
    const n = Math.max(1, Math.round(Lr / avg));
    const ws: number[] = [];
    let sum = 0;
    for (let j = 0; j < n; j++) { const r = rng.range(0.78, 1.28); ws.push(r); sum += r; }
    const t = unit(sub(B, A));
    let s = s0;
    const front = { x: -nIn.x, z: -nIn.z };
    const yawF = Math.atan2(front.x, front.z);
    for (let j = 0; j < n; j++) {
      const w = (ws[j]! / sum) * Lr;
      const cx = A.x + t.x * (s + w / 2) + nIn.x * (depth / 2), cz = A.z + t.z * (s + w / 2) + nIn.z * (depth / 2);
      s += w;
      dbg('tried');
      if (zone === 3 && rng.chance(0.28)) { dbg('zskip'); continue; }
      if (zone === 2 && rng.chance(0.05)) { dbg('zskip'); continue; }
      const tower = zone === 0 && w > 4.6 && rng.chance(0.07);
      const dp = tower ? depth + 1.8 : depth;
      const ob = obbOf(cx + (tower ? nIn.x * 0.9 : 0), cz + (tower ? nIn.z * 0.9 : 0), yawF, w, dp);
      if (!placeable(ob)) { dbg('rej'); continue; }
      let floors = zone === 0 ? rng.int(4, 6) : zone === 1 ? rng.int(3, 5) : zone === 2 ? rng.int(2, 4) : rng.int(2, 3);
      let style: number = STYLE.plain;
      const q = rng.next();
      if (zone <= 1) style = q < 0.34 ? STYLE.plain : q < 0.54 ? STYLE.balcony : q < 0.82 ? STYLE.shop : q < 0.9 ? STYLE.timber : STYLE.stone;
      else style = q < 0.55 ? STYLE.plain : q < 0.78 ? STYLE.balcony : q < 0.9 ? STYLE.timber : q < 0.95 ? STYLE.stone : STYLE.shop;
      let roof: RoofKind = 'gable';
      const qr = rng.next();
      if (zone <= 1) roof = qr < 0.55 ? 'gable' : qr < 0.8 ? 'mansard' : qr < 0.92 ? 'hip' : 'flat';
      else roof = qr < 0.7 ? 'gable' : 'hip';
      let h = 2 + (floors - 1) * 1.5;
      let roofH = roof === 'flat' ? 0.5 : roof === 'mansard' ? rng.range(1.7, 2.3) : roof === 'hip' ? rng.range(1.5, 2.4) : Math.min(3.4, Math.max(1.4, w * 0.36 * rng.range(0.85, 1.25)));
      let roofTurn = roof === 'gable' && w < dp * 1.1 ? false : roof === 'gable' && rng.chance(zone <= 1 ? 0.32 : 0.2);
      if (tower) { floors = rng.int(9, 13); h = 2 + (floors - 1) * 1.5; roof = 'flat'; roofH = 0.7; style = STYLE.modern; roofTurn = false; }
      if (roofTurn) roofH = Math.min(3.6, Math.max(1.5, dp * 0.34 * rng.range(0.85, 1.2)));
      let wall = rng.int(0, WALL_PALETTE.length - 1);
      if (wall === prev.wall) wall = (wall + 3) % WALL_PALETTE.length;
      prev.wall = wall;
      const bb = mkB({
        x: ob.x, z: ob.z, yaw: yawF, w, d: dp, h, roof, roofH, roofTurn, wall, roofCol: rng.int(0, ROOF_PALETTE.length - 1), style, floors,
        dist: distOf(cx, cz), seed: rng.next() * 50,
        awning: style === STYLE.shop && rng.chance(0.75) ? rng.int(0, AWNING_PALETTE.length - 1) : -1,
      });
      if (tower) bb.wall = 10;
      addBldg(bb);
      lotCount++;
    }
    void L;
  };

  const lampRng = createRng(deriveSeed(seed, 'fabric:lamps'));
  for (const cl of cells) {
    const rng = cellRng(cl);
    if (cl.park) {
      // park cell: lawn with trees and a path cross
      const Pk = insetPoly(cl.P, 2.2, cl.sgn);
      quads.push({ p: [cl.P[0]!, cl.P[1]!, cl.P[2]!, cl.P[3]!], y: 0.1, kind: 4, tint: rng.next() });
      if (Pk.every((q) => Number.isFinite(q.x))) {
        const nT = Math.round(10 + rng.next() * 6);
        for (let t = 0; t < nT; t++) {
          const f1 = rng.range(0.08, 0.92), f2 = rng.range(0.08, 0.92);
          const pt = lerp2(lerp2(Pk[0]!, Pk[1]!, f1), lerp2(Pk[3]!, Pk[2]!, f1), f2);
          addTree(pt.x, pt.z, rng.range(0.9, 1.5), rng.chance(0.6) ? 0 : rng.chance(0.5) ? 1 : 2, 0.1);
        }
      }
      continue;
    }
    // carriageway layer: whole cell
    const old = cl.rho < 0.5 || rng.chance(0.12);
    const cobble = old && rng.chance(0.78);
    quads.push({ p: [cl.P[0]!, cl.P[1]!, cl.P[2]!, cl.P[3]!], y: 0.05, kind: cobble ? 1 : 0, tint: rng.next() });
    const Q = insetPoly(cl.P, 1.8, cl.sgn);
    if (Q.some((q) => !Number.isFinite(q.x))) { dbg('qnan'); continue; }
    // plateau
    if (!cl.pocket) quads.push({ p: [Q[0]!, Q[1]!, Q[2]!, Q[3]!], y: 0.13, kind: 2, tint: rng.next() });
    for (let e = 0; e < 4; e++) {
      const a = Q[e]!, b = Q[(e + 1) % 4]!;
      const nI = inN(a, b, cl.sgn);
      curbs.push({ a, b, n: { x: -nI.x, z: -nI.z }, y0: 0.05, y1: 0.13 });
    }
    // lane dashes + zebra crossings along the shared (lower) edges
    if (o.markings && cl.rho < 0.88) {
      for (const [ea, eb, isU] of [[0, 1, 0], [0, 3, 1]] as const) {
        const a = cl.P[ea]!, b = cl.P[eb]!;
        const t = unit(sub(b, a));
        const nrm = { x: -t.z, z: t.x };
        const Lq = len(sub(b, a));
        for (let s = 4.6; s < Lq - 4.6 - 1.0; s += 2.6) {
          const p0 = { x: a.x + t.x * s, z: a.z + t.z * s }, p1 = { x: a.x + t.x * (s + 1.3), z: a.z + t.z * (s + 1.3) };
          markThin.push({ p: [{ x: p0.x + nrm.x * 0.07, z: p0.z + nrm.z * 0.07 }, { x: p1.x + nrm.x * 0.07, z: p1.z + nrm.z * 0.07 }, { x: p1.x - nrm.x * 0.07, z: p1.z - nrm.z * 0.07 }, { x: p0.x - nrm.x * 0.07, z: p0.z - nrm.z * 0.07 }], y: 0.062, kind: 8, tint: 0 });
        }
        // zebra crossings at both ends of the street segment
        if (cl.rho < 0.7 && !isU) {
          for (const end of [0, 1]) {
            const s0 = end === 0 ? 2.3 : Lq - 3.3;
            const p0 = { x: a.x + t.x * s0, z: a.z + t.z * s0 }, p1 = { x: a.x + t.x * (s0 + 1.0), z: a.z + t.z * (s0 + 1.0) };
            quads.push({ p: [{ x: p0.x + nrm.x * 1.6, z: p0.z + nrm.z * 1.6 }, { x: p1.x + nrm.x * 1.6, z: p1.z + nrm.z * 1.6 }, { x: p1.x - nrm.x * 1.6, z: p1.z - nrm.z * 1.6 }, { x: p0.x - nrm.x * 1.6, z: p0.z - nrm.z * 1.6 }], y: 0.064, kind: 6, tint: 0 });
          }
        }
      }
    }
    // lamps and street trees on the plateau rim
    for (let e = 0; e < 4; e++) {
      const a = Q[e]!, b = Q[(e + 1) % 4]!;
      const L = len(sub(b, a));
      const t = unit(sub(b, a));
      const nI = inN(a, b, cl.sgn);
      const avenue = ((cl.i * 7 + cl.k * 13 + e * 5 + (cl.side > 0 ? 1 : 3)) % 3) === 0;
      if (o.lampStep > 0 && cl.rho < 0.9) {
        for (let s = 3.0 + lampRng.range(0, 2); s < L - 2.0; s += o.lampStep) {
          const x = a.x + t.x * s + nI.x * 0.3, z = a.z + t.z * s + nI.z * 0.3;
          if (inCircle(x, z, 0) || field.roadDist(x, z) < ROAD_HALF_WIDTH + 1.5) continue;
          lamps.push({ x, z, dist: distOf(x, z) });
        }
      }
      if (avenue && cl.rho < 0.92) {
        const step = o.lotScale > 1.8 ? 15 : 9.5;
        for (let s = 5.5 + lampRng.range(0, 2); s < L - 3.5; s += step) {
          const x = a.x + t.x * s + nI.x * 0.5, z = a.z + t.z * s + nI.z * 0.5;
          if (inCircle(x, z, 1) || field.roadDist(x, z) < ROAD_HALF_WIDTH + 2.4) continue;
          addTree(x, z, 0.55 + lampRng.next() * 0.2, 0);
        }
      }
    }
    if (cl.pocket) { dbg('pocketcell'); continue; }
    dbg('rowcell');
    // building rows
    const Bq = insetPoly(Q, 0.9, cl.sgn);
    const lens = [0, 1, 2, 3].map((e) => len(sub(Bq[(e + 1) % 4]!, Bq[e]!)));
    const minDim = Math.min(Math.min(lens[0]!, lens[2]!), Math.min(lens[1]!, lens[3]!));
    if (!(minDim > 7)) { dbg('mindim'); continue; }
    const zone = zoneOf(cl.rho);
    const depth = Math.min(minDim * 0.4, zone <= 1 ? rng.range(5.4, 6.8) : zone === 2 ? rng.range(5.0, 6.2) : rng.range(4.6, 5.6));
    const longPair = lens[0]! + lens[2]! >= lens[1]! + lens[3]! ? 0 : 1;
    const prev = { wall: -1 };
    for (const phase of [0, 1]) {
      for (let e = 0; e < 4; e++) {
        const isLong = e % 2 === longPair;
        if ((phase === 0) !== isLong) continue;
        const A = Bq[e]!, B = Bq[(e + 1) % 4]!;
        const nI = inN(A, B, cl.sgn);
        const Lq = len(sub(B, A));
        const inset = isLong ? 0 : depth * 0.98;
        fillEdge(cl, A, B, nI, inset, Lq - inset, depth, rng, prev);
      }
    }
    // courtyard garden
    const Cq = insetPoly(Bq, depth + 0.5, cl.sgn);
    const cw = Math.min(len(sub(Cq[1]!, Cq[0]!)), len(sub(Cq[3]!, Cq[0]!)));
    const cc = { x: (Cq[0]!.x + Cq[1]!.x + Cq[2]!.x + Cq[3]!.x) / 4, z: (Cq[0]!.z + Cq[1]!.z + Cq[2]!.z + Cq[3]!.z) / 4 };
    if (cw > 3.4 && area2(Cq) * cl.sgn > 0 && !inCircle(cc.x, cc.z, 4) && field.roadDist(cc.x, cc.z) > 7) {
      quads.push({ p: [Cq[0]!, Cq[1]!, Cq[2]!, Cq[3]!], y: 0.14, kind: 4, tint: rng.next() });
      const nT = zone === 3 ? 3 : zone === 2 ? 2 : 1 + (cw > 6 ? 1 : 0);
      for (let t = 0; t < nT; t++) {
        const f1 = rng.range(0.2, 0.8), f2 = rng.range(0.2, 0.8);
        const pt = lerp2(lerp2(Cq[0]!, Cq[1]!, f1), lerp2(Cq[3]!, Cq[2]!, f1), f2);
        addTree(pt.x, pt.z, rng.range(0.75, 1.15), rng.chance(0.7) ? 0 : 2, 0.14);
      }
    }
  }
  for (const m of markThin) quads.push(m);

  // ---------- quays, embankment roads, bridges ----------
  const quays: QuaySide[] = [];
  const quayR = Rbase * 1.02;
  const rpSample: number[] = [];
  for (let a = -quayR; a <= quayR; a += 3) rpSample.push(a);
  const sq = (s: number) => Math.sqrt(1 + s * s);
  for (const side of [1, -1] as const) {
    const wall: Vec2[] = [], edge: Vec2[] = [];
    for (const a of rpSample) {
      const sl = slopeAt(a);
      const bw = rbAt(a) + side * (W - 0.3) * sq(sl);
      const be = rbAt(a) + side * (V0 - 1.8 * sq(sl));
      const wp = toW(a, bw), ep = toW(a, be);
      wall.push(wp);
      edge.push(ep);
    }
    quays.push({ wall, edge, side });
    // promenade + embankment road half (river side of grid line)
    for (let j = 0; j < rpSample.length - 1; j++) {
      const w0 = wall[j]!, w1 = wall[j + 1]!, e0 = edge[j]!, e1 = edge[j + 1]!;
      quads.push({ p: [w0, w1, e1, e0], y: 0.2, kind: 5, tint: (j % 5) / 5 });
      const a0 = rpSample[j]!, a1 = rpSample[j + 1]!;
      const road0 = toW(a0, rbAt(a0) + side * V0), road1 = toW(a1, rbAt(a1) + side * V0);
      quads.push({ p: [e0, e1, road1, road0], y: 0.05, kind: 0, tint: 0.3 });
      // river-side curb of the road
      curbs.push({ a: e0, b: e1, n: unit(sub(e0, w0)), y0: 0.05, y1: 0.2 });
    }
    // quay trees + lamps
    for (let j = 2; j < rpSample.length - 2; j += 4) {
      const a = rpSample[j]!;
      const wpt = wall[j]!, ept = edge[j]!;
      const mx = wpt.x + (ept.x - wpt.x) * 0.55, mz = wpt.z + (ept.z - wpt.z) * 0.55;
      if (Math.hypot(mx, mz) > quayR * 0.97) continue;
      if (inCircle(mx, mz, 0.5)) continue;
      if (j % 8 === 2) addTree(mx, mz, 0.7, 0, 0.2);
      else if (o.lampStep > 0) lamps.push({ x: wpt.x + (ept.x - wpt.x) * 0.2, z: wpt.z + (ept.z - wpt.z) * 0.2, dist: distOf(mx, mz) });
      void a;
    }
  }

  // bridges on every 4th street across the river
  const bridges: BridgePlan[] = [];
  {
    const br = createRng(deriveSeed(seed, 'fabric:bridges'));
    const start = br.int(1, 3);
    for (let i = start; i < us.length; i += 4) {
      const u = us[i]!;
      const pa = map(u, -V0), pb = map(u, V0);
      const m = { x: (pa.x + pb.x) / 2, z: (pa.z + pb.z) / 2 };
      if (Math.hypot(m.x, m.z) > Rbase * 0.9 || inCircle(m.x, m.z, 0)) continue;
      if (bridges.some((b) => Math.hypot((b.a.x + b.b.x) / 2 - m.x, (b.a.z + b.b.z) / 2 - m.z) < 80)) continue;
      bridges.push({ a: pa, b: pb, width: 5.6, dist: distOf(m.x, m.z) });
    }
  }

  // ---------- boats ----------
  const boats: BoatSpec[] = [];
  {
    const br = createRng(deriveSeed(seed, 'fabric:boats'));
    for (let i = 0; i < o.boats; i++) boats.push({ a: br.range(-quayR * 0.9, quayR * 0.9), speed: (br.chance(0.5) ? 1 : -1) * br.range(2.5, 5.5), lane: (br.chance(0.5) ? 1 : -1) * br.range(2.5, 8), kind: br.int(0, 3), phase: br.range(0, 6.28) });
  }
  const riverRange = quayR * 0.96;
  const riverAt = (a: number, lane: number, out: { x: number; z: number; heading: number }): void => {
    const sl = slopeAt(a);
    const p = toW(a, rbAt(a) + lane * sq(sl));
    out.x = p.x; out.z = p.z;
    const q = toW(a + 1, rbAt(a + 1));
    const q0 = toW(a, rbAt(a));
    out.heading = Math.atan2(q.x - q0.x, q.z - q0.z);
  };

  // ---------- traffic routes along street lines ----------
  const trafficRoutes: Vec2[][] = [];
  {
    const tr = createRng(deriveSeed(seed, 'fabric:routes'));
    const lineRoute = (fn: (s: number) => Vec2, s0: number, s1: number): void => {
      let cur: Vec2[] = [];
      const flush = () => { if (cur.length >= 14) trafficRoutes.push(cur); cur = []; };
      for (let s = s0; s <= s1; s += 3) {
        const p = fn(s);
        const rc = outline(p.x, p.z);
        const ok = Math.hypot(p.x, p.z) < rc * 0.96 && field.riverDist(p.x, p.z) > W + 4 && field.heightAt(p.x, p.z) < 0.8 && !inCircle(p.x, p.z, -2) && !inPark(p.x, p.z, 1);
        if (ok) cur.push(p); else flush();
      }
      flush();
    };
    const uPick = tr.shuffle(us.map((_, i) => i)).slice(0, 7);
    for (const i of uPick) { lineRoute((s) => map(us[i]!, s), V0, 300); lineRoute((s) => map(us[i]!, -s), V0, 300); }
    for (const k of [0, 2, 4, 6]) {
      if (vPos[k] !== undefined) lineRoute((s) => map(s, vPos[k]!), -300, 300);
      if (vNeg[k] !== undefined) lineRoute((s) => map(s, vNeg[k]!), -300, 300);
    }
  }

  // ---------- built mask ----------
  const bins = new Map<number, number[]>();
  const keptQuads: Vec2[][] = [];
  const BIN = 32;
  const bkey = (ix: number, iz: number) => (ix + 64) * 256 + (iz + 64);
  for (const cl of cells) {
    if (cl.park) continue;
    const qi = keptQuads.length;
    keptQuads.push(cl.P);
    let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
    for (const p of cl.P) { x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); z0 = Math.min(z0, p.z); z1 = Math.max(z1, p.z); }
    for (let ix = Math.floor(x0 / BIN); ix <= Math.floor(x1 / BIN); ix++) for (let iz = Math.floor(z0 / BIN); iz <= Math.floor(z1 / BIN); iz++) {
      const k = bkey(ix, iz);
      let l = bins.get(k);
      if (!l) { l = []; bins.set(k, l); }
      l.push(qi);
    }
  }
  const built = (x: number, z: number): boolean => {
    const l = bins.get(bkey(Math.floor(x / BIN), Math.floor(z / BIN)));
    if (!l) return false;
    const p = { x, z };
    for (const qi of l) if (pointInQuad(p, keptQuads[qi]!)) return true;
    return false;
  };

  return {
    bldgs, quads, disks, curbs, lamps, trees, bridges, quays, plazas, fountains, clocks, stalls, landmarks, boats, trafficRoutes, districts, built, riverAt, riverRange,
    stats: { cells: cells.length, lots: lotCount },
  };
}
