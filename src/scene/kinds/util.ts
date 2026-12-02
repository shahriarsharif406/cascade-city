import * as THREE from 'three';
import type { Bag } from '../geom';
import type { MatKey } from '../materials';
import type { NodeView } from '../nodeView';
import type { BuildingMat } from '../materials';

export type Mats = Record<MatKey, THREE.MeshStandardMaterial>;
export interface KindCtx {
  readonly mats: Mats;
  readonly view: NodeView;
  readonly citySeed: number;
  readonly newBuildingMat: (base?: number) => BuildingMat;
}
export type KindBuilder = (ctx: KindCtx) => void;

/** Triangular prism roof (apex up) spanning width w (x), length len (z), height h. Indexed, flat normals, uv. */
export function gableGeometry(w: number, h: number, len: number): THREE.BufferGeometry {
  const hw = w / 2, hl = len / 2;
  const P = [
    [-hw, 0, -hl], [hw, 0, -hl], [0, h, -hl],
    [-hw, 0, hl], [hw, 0, hl], [0, h, hl],
  ] as const;
  const faces: number[][] = [[0, 2, 1], [3, 4, 5], [0, 3, 5, 2], [1, 2, 5, 4], [0, 1, 4, 3]];
  const pos: number[] = [], idx: number[] = [], uv: number[] = [];
  for (const f of faces) {
    const base = pos.length / 3;
    for (const i of f) {
      const p = P[i]!;
      pos.push(p[0], p[1], p[2]);
      uv.push(0, 0);
    }
    for (let k = 1; k < f.length - 1; k++) idx.push(base, base + k, base + k + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

export function gable(bag: Bag, key: string, w: number, h: number, len: number, x: number, y: number, z: number, ry = 0): void {
  bag.place(key, gableGeometry(w, h, len), x, y, z, 0, ry, 0);
}

/** Parabolic dish profile (lathe points). */
export function dishProfile(r: number, depth: number): [number, number][] {
  const pts: [number, number][] = [];
  for (let i = 0; i <= 8; i++) {
    const t = i / 8;
    pts.push([0.001 + t * r, depth * t * t]);
  }
  return pts;
}
