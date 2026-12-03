/** Small flat-shaded triangle soup builder used for the fabric archetypes (roofs, awnings, lamps, masonry). */
import * as THREE from 'three';

export type V3 = readonly [number, number, number];

export class TriBuf {
  readonly pos: number[] = [];
  readonly nor: number[] = [];
  readonly col: number[] = [];
  readonly ex: number[] = [];
  /** Optional transform applied to every vertex (rotation + translation) and normal (rotation). */
  xf: THREE.Matrix4 | null = null;
  inside: V3 = [0, 0.4, 0];
  private readonly _n = new THREE.Vector3();
  private readonly _a = new THREE.Vector3();
  private readonly _b = new THREE.Vector3();
  private readonly _c = new THREE.Vector3();
  private readonly _nm = new THREE.Matrix3();

  /** One triangle; winding is auto-corrected so the normal faces away from `inside` unless `keep` is set. */
  tri(a: V3, b: V3, c: V3, color: number | null = null, ex = 0, keep = false): this {
    this._a.set(a[0], a[1], a[2]);
    this._b.set(b[0], b[1], b[2]);
    this._c.set(c[0], c[1], c[2]);
    this._n.copy(this._b).sub(this._a).cross(this._c.clone().sub(this._a));
    if (this._n.lengthSq() < 1e-14) return this;
    this._n.normalize();
    let flip = false;
    if (!keep) {
      const cx = (a[0] + b[0] + c[0]) / 3 - this.inside[0], cy = (a[1] + b[1] + c[1]) / 3 - this.inside[1], cz = (a[2] + b[2] + c[2]) / 3 - this.inside[2];
      flip = this._n.x * cx + this._n.y * cy + this._n.z * cz < 0;
    }
    const v: V3[] = flip ? [a, c, b] : [a, b, c];
    if (flip) this._n.negate();
    const nn = this._n.clone();
    if (this.xf) {
      this._nm.getNormalMatrix(this.xf);
      nn.applyMatrix3(this._nm).normalize();
    }
    const tc = color === null ? null : new THREE.Color(color);
    const p = new THREE.Vector3();
    for (const q of v) {
      p.set(q[0], q[1], q[2]);
      if (this.xf) p.applyMatrix4(this.xf);
      this.pos.push(p.x, p.y, p.z);
      this.nor.push(nn.x, nn.y, nn.z);
      if (tc) this.col.push(tc.r, tc.g, tc.b);
      this.ex.push(ex);
    }
    return this;
  }
  quad(a: V3, b: V3, c: V3, d: V3, color: number | null = null, ex = 0, keep = false): this {
    this.tri(a, b, c, color, ex, keep);
    this.tri(a, c, d, color, ex, keep);
    return this;
  }
  /** Axis-aligned box (before xf), per-face colour optional. */
  box(cx: number, cy: number, cz: number, sx: number, sy: number, sz: number, color: number | null = null, ex = 0, frontEx?: number, backEx?: number): this {
    const x0 = cx - sx / 2, x1 = cx + sx / 2, y0 = cy - sy / 2, y1 = cy + sy / 2, z0 = cz - sz / 2, z1 = cz + sz / 2;
    const saved = this.inside;
    this.inside = [cx, cy, cz];
    this.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], color, frontEx ?? ex);
    this.quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], color, backEx ?? ex);
    this.quad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], color, ex);
    this.quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], color, ex);
    this.quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], color, ex);
    this.inside = saved;
    return this;
  }
  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    if (this.col.length) g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    return g;
  }
}

/** Roof archetypes on a unit footprint (x,z in -0.5..0.5, y 0..1). `aMix` per vertex: 0 roof, 1 wall, 2 brick, 3 window, 4 concrete. */
export function roofGeometry(kind: 'gable' | 'hip' | 'mansard' | 'flat' | 'spire'): THREE.BufferGeometry {
  const t = new TriBuf();
  t.inside = [0, 0.4, 0];
  if (kind === 'gable') {
    const xl = -0.52, xr = 0.52;
    t.quad([xl, -0.07, 0.57], [xr, -0.07, 0.57], [xr, 1, 0], [xl, 1, 0], null, 0);
    t.quad([xr, -0.07, -0.57], [xl, -0.07, -0.57], [xl, 1, 0], [xr, 1, 0], null, 0);
    t.tri([xl, 0, -0.5], [xl, 0, 0.5], [xl, 1, 0], null, 1);
    t.tri([xr, 0, 0.5], [xr, 0, -0.5], [xr, 1, 0], null, 1);
  } else if (kind === 'hip') {
    const e = 0.54;
    t.quad([-e, -0.07, e], [e, -0.07, e], [0.2, 1, 0], [-0.2, 1, 0], null, 0);
    t.quad([e, -0.07, -e], [-e, -0.07, -e], [-0.2, 1, 0], [0.2, 1, 0], null, 0);
    t.tri([-e, -0.07, -e], [-e, -0.07, e], [-0.2, 1, 0], null, 0);
    t.tri([e, -0.07, e], [e, -0.07, -e], [0.2, 1, 0], null, 0);
  } else if (kind === 'mansard') {
    const e = 0.54, m = 0.42, tp = 0.3;
    const ring = (h: number, r: number): V3[] => [[-r, h, r], [r, h, r], [r, h, -r], [-r, h, -r]];
    const A = ring(-0.07, e), B = ring(0.62, m), C = ring(1.0, tp);
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4;
      t.quad(A[i]!, A[j]!, B[j]!, B[i]!, null, 0);
      t.quad(B[i]!, B[j]!, C[j]!, C[i]!, null, 0);
    }
    t.quad(C[0]!, C[1]!, C[2]!, C[3]!, null, 0);
    for (const zs of [1, -1]) {
      for (const x of [-0.24, 0, 0.24]) {
        const z = zs * 0.475;
        const sv = t.inside;
        t.inside = [x, 0.35, z];
        t.box(x, 0.36, z, 0.115, 0.2, 0.07, null, 0, zs > 0 ? 3 : 0, zs > 0 ? undefined : 3);
        t.box(x, 0.5, z, 0.14, 0.045, 0.1, null, 0);
        t.inside = sv;
      }
    }
    // front/back windows need the window mix only on the outward face: box() applies frontEx to +z; flip for the back row below
  } else if (kind === 'flat') {
    t.inside = [0, 0.5, 0];
    t.box(0, 0.5, 0, 1, 1, 1, null, 4);
    const sv = t.inside;
    t.inside = [0.2, 1.4, 0.1];
    t.box(0.2, 1.35, 0.1, 0.3, 0.7, 0.26, null, 4);
    t.inside = sv;
  } else {
    const r = 0.56;
    const apex: V3 = [0, 1, 0];
    const base: V3[] = [[-r, -0.06, r], [r, -0.06, r], [r, -0.06, -r], [-r, -0.06, -r]];
    for (let i = 0; i < 4; i++) t.tri(base[i]!, base[(i + 1) % 4]!, apex, null, 0);
  }
  const g = t.build();
  g.setAttribute('aMix', new THREE.Float32BufferAttribute(t.ex, 1));
  return g;
}

export function awningGeometry(): THREE.BufferGeometry {
  const t = new TriBuf();
  t.inside = [0, 0.2, 0.4];
  // origin at the wall face, projects +z, slopes down to the front; unit width centred on x
  t.quad([-0.5, 0.42, 0], [0.5, 0.42, 0], [0.5, 0.1, 1], [-0.5, 0.1, 1], null, 0);
  t.quad([-0.5, 0.1, 1], [0.5, 0.1, 1], [0.5, 0.0, 1], [-0.5, 0.0, 1], null, 0);
  t.tri([-0.5, 0.42, 0], [-0.5, 0.1, 1], [-0.5, 0.0, 1], null, 0);
  t.tri([0.5, 0.42, 0], [0.5, 0.1, 1], [0.5, 0.0, 1], null, 0);
  const g = t.build();
  g.setAttribute('aMix', new THREE.Float32BufferAttribute(t.ex, 1));
  return g;
}

/** Street lamp: pole + curved arm + lantern; aLamp = 1 on the lantern. Origin at ground. */
export function lampGeometry(): THREE.BufferGeometry {
  const t = new TriBuf();
  const grey = 0x6c7a80;
  t.inside = [0, 1, 0];
  const mk = (cx: number, cy: number, cz: number, sx: number, sy: number, sz: number, c: number, lampMask: number) => {
    const sv = t.inside;
    t.inside = [cx, cy, cz];
    t.box(cx, cy, cz, sx, sy, sz, c, lampMask);
    t.inside = sv;
  };
  mk(0, 0.1, 0, 0.2, 0.2, 0.2, grey, 0);
  mk(0, 1.05, 0, 0.07, 1.9, 0.07, grey, 0);
  mk(0.14, 2.0, 0, 0.3, 0.05, 0.05, grey, 0);
  mk(0.28, 1.9, 0, 0.17, 0.22, 0.17, 0xffe3a0, 1);
  mk(0.28, 2.05, 0, 0.21, 0.05, 0.21, grey, 0);
  const g = t.build();
  g.setAttribute('aLamp', new THREE.Float32BufferAttribute(t.ex, 1));
  return g;
}
