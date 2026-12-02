/** Geometry bag: collect primitives per material key, merge once -> few draw calls per node. */
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const M = new THREE.Matrix4();
const Q = new THREE.Quaternion();
const E = new THREE.Euler();
const P = new THREE.Vector3();
const S = new THREE.Vector3();

/** Global tessellation scale for node models (set per quality tier before building; 1 = full detail). */
let SEG_SCALE = 1;
let BOX_SEGMENTS = 2;
export function setModelDetail(scale: number, boxSegments: number): void {
  SEG_SCALE = scale;
  BOX_SEGMENTS = boxSegments;
}
const sg = (n: number, min = 6): number => Math.max(min, Math.round(n * SEG_SCALE));

export class Bag {
  private readonly parts = new Map<string, THREE.BufferGeometry[]>();

  place(key: string, g: THREE.BufferGeometry, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1): this {
    E.set(rx, ry, rz);
    Q.setFromEuler(E);
    P.set(x, y, z);
    S.set(sx, sy, sz);
    M.compose(P, Q, S);
    g.applyMatrix4(M);
    let list = this.parts.get(key);
    if (!list) {
      list = [];
      this.parts.set(key, list);
    }
    list.push(g);
    return this;
  }
  /** Rounded box standing on y (bottom face at y), centred on x/z. */
  box(key: string, w: number, h: number, d: number, x: number, y: number, z: number, ry = 0, r = 0.08): this {
    const rad = Math.max(0.001, Math.min(r, w / 2 - 0.001, h / 2 - 0.001, d / 2 - 0.001));
    return this.place(key, new RoundedBoxGeometry(w, h, d, BOX_SEGMENTS, rad), x, y + h / 2, z, 0, ry, 0);
  }
  /** Cylinder standing on y. */
  cyl(key: string, rTop: number, rBot: number, h: number, x: number, y: number, z: number, seg = 28): this {
    return this.place(key, new THREE.CylinderGeometry(rTop, rBot, h, sg(seg), 1), x, y + h / 2, z);
  }
  /** Cylinder lying along X (rz=PI/2) or Z (rx=PI/2), centred at x,y,z. */
  pipe(key: string, r: number, len: number, x: number, y: number, z: number, axis: 'x' | 'z' | 'y' = 'x', seg = 12): this {
    const g = new THREE.CylinderGeometry(r, r, len, sg(seg, 5), 1);
    if (axis === 'x') return this.place(key, g, x, y, z, 0, 0, Math.PI / 2);
    if (axis === 'z') return this.place(key, g, x, y, z, Math.PI / 2, 0, 0);
    return this.place(key, g, x, y, z);
  }
  torus(key: string, r: number, tube: number, x: number, y: number, z: number, horizontal = true): this {
    return this.place(key, new THREE.TorusGeometry(r, tube, sg(10, 5), sg(28, 10)), x, y, z, horizontal ? Math.PI / 2 : 0, 0, 0);
  }
  sphere(key: string, r: number, x: number, y: number, z: number, sx = 1, sy = 1, sz = 1, seg = 20): this {
    return this.place(key, new THREE.SphereGeometry(r, sg(seg, 8), Math.max(6, sg(seg, 8) >> 1)), x, y, z, 0, 0, 0, sx, sy, sz);
  }
  cone(key: string, r: number, h: number, x: number, y: number, z: number, seg = 24): this {
    return this.place(key, new THREE.ConeGeometry(r, h, sg(seg), 1), x, y + h / 2, z);
  }
  lathe(key: string, pts: readonly (readonly [number, number])[], x: number, y: number, z: number, seg = 48): this {
    const v = pts.map((p) => new THREE.Vector2(p[0], p[1]));
    return this.place(key, new THREE.LatheGeometry(v, sg(seg, 10)), x, y, z);
  }
  /** Thin strut between two points. */
  strut(key: string, r: number, ax: number, ay: number, az: number, bx: number, by: number, bz: number, seg = 6): this {
    const dx = bx - ax, dy = by - ay, dz = bz - az;
    const len = Math.hypot(dx, dy, dz);
    if (len < 1e-6) return this;
    const g = new THREE.CylinderGeometry(r, r, len, seg, 1);
    const dir = new THREE.Vector3(dx / len, dy / len, dz / len);
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
    g.applyQuaternion(q);
    g.translate((ax + bx) / 2, (ay + by) / 2, (az + bz) / 2);
    let list = this.parts.get(key);
    if (!list) {
      list = [];
      this.parts.set(key, list);
    }
    list.push(g);
    return this;
  }
  /** Merge each key and add a mesh using `mats[key]`. Missing material -> throws (programming error). */
  build(mats: Readonly<Record<string, THREE.Material>>, into: THREE.Group = new THREE.Group(), cast = true, receive = true): THREE.Group {
    for (const [key, list] of this.parts) {
      const mat = mats[key];
      if (!mat) throw new Error(`[scene] no material for key "${key}"`);
      const flat = list.map((g) => (g.index ? g.toNonIndexed() : g));
      const merged = flat.length === 1 ? flat[0]! : mergeGeometries(flat, false);
      if (!merged) throw new Error(`[scene] merge failed for "${key}"`);
      for (const g of list) if (g !== merged) g.dispose();
      for (const g of flat) if (g !== merged) g.dispose();
      const mesh = new THREE.Mesh(merged, mat);
      mesh.name = key;
      mesh.castShadow = cast;
      mesh.receiveShadow = receive;
      into.add(mesh);
    }
    this.parts.clear();
    return into;
  }
}
