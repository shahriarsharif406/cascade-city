/** Ambient traffic: instanced cars gliding along road centre-lines (cosmetic life). */
import * as THREE from 'three';
import type { Vec2 } from '../contracts';
import { Bag } from './geom';
import type { Mats } from './kinds/util';

const PALETTE = [0xfff8ec, 0xff8a3d, 0x00c2d1, 0xffc94a, 0xff5e62, 0x1de9b6, 0xf3e3c3, 0x7fd8e6];

export class Traffic {
  readonly mesh: THREE.InstancedMesh;
  private readonly cars: { road: number; s: number; v: number; lane: number }[] = [];
  private readonly lens: number[] = [];
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly p = new THREE.Vector3();
  private readonly one = new THREE.Vector3(1, 1, 1);
  private readonly up = new THREE.Vector3(0, 1, 0);

  constructor(private readonly roads: readonly (readonly Vec2[])[], count: number, mats: Mats, seed: number) {
    const bag = new Bag();
    bag.box('body', 0.95, 0.5, 2.1, 0, 0.12, 0, 0, 0.14);
    bag.box('body', 0.82, 0.38, 1.0, 0, 0.6, -0.1, 0, 0.12);
    const merged = bag.build({ body: mats.stripeWhite }, new THREE.Group(), false, false);
    const geos: THREE.BufferGeometry[] = [];
    merged.children.forEach((c) => geos.push((c as THREE.Mesh).geometry));
    // body colour via instanceColor on a single material; cabin kept as a second instanced mesh sharing matrices
    const g = geos[0]!;
    const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.35, metalness: 0.3 });
    this.mesh = new THREE.InstancedMesh(g, mat, Math.max(1, roads.length ? count : 0));
    this.mesh.castShadow = false;
    this.mesh.frustumCulled = false;
    this.mesh.name = 'traffic';
    let s0 = seed >>> 0 || 1;
    const rnd = () => {
      s0 = (Math.imul(s0, 1664525) + 1013904223) >>> 0;
      return s0 / 4294967296;
    };
    for (const r of roads) this.lens.push(Math.max(1, r.length - 1));
    const col = new THREE.Color();
    const n = roads.length ? count : 0;
    for (let i = 0; i < n; i++) {
      const road = Math.floor(rnd() * roads.length);
      const dir = rnd() < 0.5 ? 1 : -1;
      this.cars.push({ road, s: rnd() * this.lens[road]!, v: dir * (6 + rnd() * 6), lane: dir * 0.9 });
      col.setHex(PALETTE[Math.floor(rnd() * PALETTE.length)]!);
      this.mesh.setColorAt(i, col);
    }
    this.mesh.count = n;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }

  update(dt: number): void {
    for (let i = 0; i < this.cars.length; i++) {
      const c = this.cars[i]!;
      const pts = this.roads[c.road]!;
      const len = this.lens[c.road]!;
      c.s += (c.v * dt) / 3;
      if (c.s >= len) c.s -= len;
      if (c.s < 0) c.s += len;
      const i0 = Math.min(pts.length - 2, Math.floor(c.s)), f = c.s - i0;
      const a = pts[i0]!, b = pts[i0 + 1]!;
      const dx = b.x - a.x, dz = b.z - a.z;
      const l = Math.hypot(dx, dz) || 1;
      const nx = -dz / l, nz = dx / l;
      const x = a.x + dx * f + nx * c.lane, z = a.z + dz * f + nz * c.lane;
      const heading = Math.atan2(dx, dz) + (c.v < 0 ? Math.PI : 0);
      this.q.setFromAxisAngle(this.up, heading);
      this.p.set(x, 0.3, z);
      this.mesh.setMatrixAt(i, this.m.compose(this.p, this.q, this.one));
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}
