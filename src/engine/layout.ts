/** Deterministic layout helpers for generateCity: river, free-spot placement, k-means, farthest-point sampling. */
import type { Rng, Vec2 } from '../contracts';

export interface Disc {
  readonly x: number;
  readonly z: number;
  readonly r: number;
}

export const dist = (a: Vec2, b: Vec2): number => Math.hypot(a.x - b.x, a.z - b.z);
/** Round to 0.1; `+ 0` normalises -0 so JSON round trips are lossless. */
export const round1 = (v: number): number => Math.round(v * 10) / 10 + 0;

/** Distance from p to a polyline. */
export function distToPolyline(p: Vec2, line: readonly Vec2[]): number {
  if (line.length === 0) return Infinity;
  let best = Infinity;
  for (let i = 0; i + 1 < line.length; i++) {
    const a = line[i]!;
    const b = line[i + 1]!;
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const len2 = dx * dx + dz * dz;
    const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.z - a.z) * dz) / len2));
    best = Math.min(best, Math.hypot(p.x - (a.x + t * dx), p.z - (a.z + t * dz)));
  }
  return best;
}

/** A gently meandering river across the map (horizontal or vertical), as a polyline. */
export function makeRiver(rng: Rng, extent: number): Vec2[] {
  const horizontal = rng.chance(0.5);
  const offset = rng.range(-0.3, 0.3) * extent;
  const amp = rng.range(0.06, 0.14) * extent;
  const phase = rng.range(0, Math.PI * 2);
  const waves = rng.range(0.8, 1.6);
  const pts: Vec2[] = [];
  const n = 11;
  for (let i = 0; i < n; i++) {
    const t = i / (n - 1);
    const along = (t * 2 - 1) * extent;
    const across = offset + amp * Math.sin(phase + t * Math.PI * 2 * waves);
    pts.push(horizontal ? { x: round1(along), z: round1(across) } : { x: round1(across), z: round1(along) });
  }
  return pts;
}

export interface Placer {
  place(target: Vec2, r: number): Vec2;
  occupy(p: Vec2, r: number): void;
  isFree(p: Vec2, r: number): boolean;
  readonly discs: readonly Disc[];
}

export function createPlacer(extent: number, river: readonly Vec2[], waterWidth: number, margin: number): Placer {
  const discs: Disc[] = [];
  const isFree = (p: Vec2, r: number): boolean => {
    if (Math.abs(p.x) + r > extent - 1 || Math.abs(p.z) + r > extent - 1) return false;
    if (distToPolyline(p, river) < r + waterWidth / 2 + 2) return false;
    for (const d of discs) if (Math.hypot(p.x - d.x, p.z - d.z) < r + d.r + margin) return false;
    return true;
  };
  const place = (target: Vec2, r: number): Vec2 => {
    const clampT = { x: Math.max(-extent + r + 1, Math.min(extent - r - 1, target.x)), z: Math.max(-extent + r + 1, Math.min(extent - r - 1, target.z)) };
    const golden = 2.399963229728653;
    for (let k = 0; k < 6000; k++) {
      const rad = 2.2 * Math.sqrt(k);
      const a = k * golden;
      const p = { x: round1(clampT.x + rad * Math.cos(a)), z: round1(clampT.z + rad * Math.sin(a)) };
      if (isFree(p, r)) {
        discs.push({ x: p.x, z: p.z, r });
        return p;
      }
    }
    for (let x = -extent; x <= extent; x += 3) {
      for (let z = -extent; z <= extent; z += 3) {
        const p = { x, z };
        if (isFree(p, r)) {
          discs.push({ x, z, r });
          return p;
        }
      }
    }
    throw new Error('[engine] generateCity: could not place a node (layout too dense)');
  };
  return {
    place,
    occupy: (p, r) => {
      discs.push({ x: p.x, z: p.z, r });
    },
    isFree,
    discs,
  };
}

/** Deterministic Lloyd iterations; initial centroids by rng. Returns k centroids. */
export function kmeans(rng: Rng, pts: readonly Vec2[], k: number, iterations = 5): Vec2[] {
  let cs: Vec2[] = rng.shuffle(pts).slice(0, k);
  for (let it = 0; it < iterations; it++) {
    const sums = cs.map(() => ({ x: 0, z: 0, n: 0 }));
    for (const p of pts) {
      let bi = 0;
      let bd = Infinity;
      cs.forEach((c, i) => {
        const d = dist(p, c);
        if (d < bd) {
          bd = d;
          bi = i;
        }
      });
      const s = sums[bi]!;
      s.x += p.x;
      s.z += p.z;
      s.n++;
    }
    cs = cs.map((c, i) => {
      const s = sums[i]!;
      return s.n > 0 ? { x: s.x / s.n, z: s.z / s.n } : c;
    });
  }
  return cs;
}

/** Farthest-point sampling: starts from `seedPts` (may be empty) and returns `count` picks from `candidates`. */
export function farthestPoints(candidates: readonly Vec2[], count: number, seedPts: readonly Vec2[], first?: Vec2): Vec2[] {
  const chosen: Vec2[] = [];
  const all = [...seedPts];
  const pool = [...candidates];
  while (chosen.length < count && pool.length > 0) {
    let bi = 0;
    if (all.length === 0 && first) {
      let bd = Infinity;
      pool.forEach((p, i) => {
        const d = dist(p, first);
        if (d < bd) {
          bd = d;
          bi = i;
        }
      });
    } else if (all.length > 0) {
      let bd = -1;
      pool.forEach((p, i) => {
        const d = Math.min(...all.map((q) => dist(p, q)));
        if (d > bd) {
          bd = d;
          bi = i;
        }
      });
    }
    const p = pool.splice(bi, 1)[0]!;
    chosen.push(p);
    all.push(p);
  }
  return chosen;
}

/** Prim MST over points; returns index pairs. */
export function mstEdges(pts: readonly Vec2[]): [number, number][] {
  const edges: [number, number][] = [];
  if (pts.length < 2) return edges;
  const inTree = new Set<number>([0]);
  while (inTree.size < pts.length) {
    let bd = Infinity;
    let be: [number, number] = [0, 0];
    for (const i of inTree) {
      for (let j = 0; j < pts.length; j++) {
        if (inTree.has(j)) continue;
        const d = dist(pts[i]!, pts[j]!);
        if (d < bd) {
          bd = d;
          be = [i, j];
        }
      }
    }
    edges.push(be);
    inTree.add(be[1]);
  }
  return edges;
}
