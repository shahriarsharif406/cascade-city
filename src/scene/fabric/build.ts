/**
 * Turns a FabricPlan into a handful of meshes (about a dozen draw calls for the whole town):
 *   walls (1 instanced box, procedural facade shader) + roofs (<=5 instanced archetypes) + awnings + lamps
 *   + paving (1 merged mesh: streets, sidewalks, squares, lawns, promenades) + masonry (1 merged mesh: quays, bridges,
 *   fountains, stadium, station) + clock faces + boats.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Vec2 } from '../../contracts';
import { TriBuf, awningGeometry, lampGeometry, roofGeometry, type V3 } from './geo';
import { AWNING_PALETTE, ROOF_PALETTE, WALL_PALETTE, type Bldg, type FabricPlan, type RoofKind } from './plan';
import { createFabricUniforms, makeFacadeMaterial, makeLampMaterial, makeMasonryMaterial, makePavingMaterial, makeRoofMaterial, type FabricUniforms } from './materials';

export interface FabricMeshes {
  readonly group: THREE.Group;
  readonly uniforms: FabricUniforms;
  update(dt: number, time: number): void;
  dispose(): void;
}

const smooth = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

// ------------------------------------------------------------------ paving buffer
class PaveBuf {
  readonly pos: number[] = [];
  readonly nor: number[] = [];
  readonly uv: number[] = [];
  readonly kind: number[] = [];
  readonly tint: number[] = [];
  private tri(a: V3, b: V3, c: V3, ua: [number, number], ub: [number, number], uc: [number, number], kind: number, tint: number, nOut?: V3): void {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz);
    if (l < 1e-12) return;
    nx /= l; ny /= l; nz /= l;
    const want: V3 = nOut ?? [0, 1, 0];
    let P = [a, b, c], U = [ua, ub, uc];
    if (nx * want[0] + ny * want[1] + nz * want[2] < 0) { P = [a, c, b]; U = [ua, uc, ub]; nx = -nx; ny = -ny; nz = -nz; }
    for (let i = 0; i < 3; i++) {
      this.pos.push(P[i]![0], P[i]![1], P[i]![2]);
      this.nor.push(nx, ny, nz);
      this.uv.push(U[i]![0], U[i]![1]);
      this.kind.push(kind);
      this.tint.push(tint);
    }
  }
  quad(p: readonly [V3, V3, V3, V3], kind: number, tint: number, nOut?: V3): void {
    this.tri(p[0], p[1], p[2], [0, 0], [1, 0], [1, 1], kind, tint, nOut);
    this.tri(p[0], p[2], p[3], [0, 0], [1, 1], [0, 1], kind, tint, nOut);
  }
  flat(p: readonly [Vec2, Vec2, Vec2, Vec2], y: number, kind: number, tint: number): void {
    this.quad([[p[0].x, y, p[0].z], [p[1].x, y, p[1].z], [p[2].x, y, p[2].z], [p[3].x, y, p[3].z]], kind, tint);
  }
  disk(x: number, z: number, r: number, y: number, kind: number, seg = 36): void {
    for (let i = 0; i < seg; i++) {
      const a0 = (i / seg) * Math.PI * 2, a1 = ((i + 1) / seg) * Math.PI * 2;
      this.tri([x, y, z], [x + Math.cos(a0) * r, y, z + Math.sin(a0) * r], [x + Math.cos(a1) * r, y, z + Math.sin(a1) * r], [0, 0], [1, 0], [1, 1], kind, 0.5);
    }
  }
  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('aKind', new THREE.Float32BufferAttribute(this.kind, 1));
    g.setAttribute('aTint', new THREE.Float32BufferAttribute(this.tint, 1));
    return g;
  }
}

function colorize(g: THREE.BufferGeometry, hex: number, jitter = 0): THREE.BufferGeometry {
  const out = g.index ? g.toNonIndexed() : g;
  if (out !== g) g.dispose();
  out.deleteAttribute('uv');
  const n = out.attributes['position']!.count;
  const c = new THREE.Color(hex);
  const arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const j = 1 + jitter * (((i * 2654435761) >>> 8) % 100 / 100 - 0.5);
    arr[i * 3] = c.r * j; arr[i * 3 + 1] = c.g * j; arr[i * 3 + 2] = c.b * j;
  }
  out.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  return out;
}

// ------------------------------------------------------------------ main
export function buildFabric(plan: FabricPlan, opts: { shadows: boolean }): FabricMeshes {
  const group = new THREE.Group();
  group.name = 'fabric';
  const U = createFabricUniforms();
  const disposers: (() => void)[] = [];
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), pv = new THREE.Vector3(), sv = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0), col = new THREE.Color();

  // ---------------- walls + roofs
  const facade = makeFacadeMaterial(U);
  const roofMat = makeRoofMaterial(U);
  disposers.push(() => { facade.dispose(); roofMat.dispose(); });
  const N = plan.bldgs.length;
  if (N > 0) {
    const wallGeo = new THREE.BoxGeometry(1, 1, 1);
    const info = new Float32Array(N * 4);
    const walls = new THREE.InstancedMesh(wallGeo, facade, N);
    const wallLin: THREE.Color[] = [];
    plan.bldgs.forEach((b, i) => {
      q.setFromAxisAngle(up, b.yaw);
      walls.setMatrixAt(i, m4.compose(pv.set(b.x, b.y0 + b.h / 2, b.z), q, sv.set(b.w, b.h, b.d)));
      const v = 0.95 + 0.1 * ((b.seed * 7.31) % 1);
      col.setHex(b.wallHex >= 0 ? b.wallHex : WALL_PALETTE[b.wall % WALL_PALETTE.length]!).multiplyScalar(v);
      walls.setColorAt(i, col);
      wallLin.push(col.clone());
      info[i * 4] = b.dist; info[i * 4 + 1] = b.style; info[i * 4 + 2] = b.floors; info[i * 4 + 3] = b.seed;
    });
    wallGeo.setAttribute('aInfo', new THREE.InstancedBufferAttribute(info, 4));
    walls.instanceMatrix.needsUpdate = true;
    if (walls.instanceColor) walls.instanceColor.needsUpdate = true;
    walls.castShadow = opts.shadows;
    walls.receiveShadow = true;
    walls.frustumCulled = false;
    walls.name = 'fabric-walls';
    group.add(walls);
    disposers.push(() => { wallGeo.dispose(); walls.dispose(); });

    const kinds: RoofKind[] = ['gable', 'hip', 'mansard', 'flat', 'spire'];
    for (const kind of kinds) {
      const idx: number[] = [];
      plan.bldgs.forEach((b, i) => { if (b.roof === kind) idx.push(i); });
      if (!idx.length) continue;
      const geo = roofGeometry(kind);
      const rInfo = new Float32Array(idx.length * 4), rWall = new Float32Array(idx.length * 3);
      const mesh = new THREE.InstancedMesh(geo, roofMat, idx.length);
      idx.forEach((bi, k) => {
        const b: Bldg = plan.bldgs[bi]!;
        const turn = b.roofTurn;
        q.setFromAxisAngle(up, b.yaw + (turn ? Math.PI / 2 : 0));
        mesh.setMatrixAt(k, m4.compose(pv.set(b.x, b.y0 + b.h, b.z), q, turn ? sv.set(b.d, b.roofH, b.w) : sv.set(b.w, b.roofH, b.d)));
        const hex = kind === 'flat' ? 0xcfc6b4 : b.roofHex >= 0 ? b.roofHex : ROOF_PALETTE[b.roofCol % ROOF_PALETTE.length]!;
        col.setHex(hex).multiplyScalar(0.92 + 0.16 * ((b.seed * 3.7) % 1));
        mesh.setColorAt(k, col);
        rInfo[k * 4] = b.dist; rInfo[k * 4 + 1] = b.style; rInfo[k * 4 + 2] = b.floors; rInfo[k * 4 + 3] = b.seed;
        const w = wallLin[bi]!;
        rWall[k * 3] = w.r; rWall[k * 3 + 1] = w.g; rWall[k * 3 + 2] = w.b;
      });
      geo.setAttribute('aInfo', new THREE.InstancedBufferAttribute(rInfo, 4));
      geo.setAttribute('aWall', new THREE.InstancedBufferAttribute(rWall, 3));
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      mesh.castShadow = opts.shadows;
      mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      mesh.name = `fabric-roofs-${kind}`;
      group.add(mesh);
      disposers.push(() => { geo.dispose(); mesh.dispose(); });
    }
  }

  // ---------------- chimneys (separate so their size does not scale with the roof)
  {
    const list: { x: number; y: number; z: number; yaw: number; h: number; c: number }[] = [];
    for (const b of plan.bldgs) {
      if (b.roof !== 'gable' && b.roof !== 'hip' && b.roof !== 'mansard') continue;
      if ((b.seed * 13.7) % 1 > 0.72 || b.w * b.d < 14) continue;
      const along = ((b.seed * 5.3) % 1 - 0.5) * 0.5;
      const lx = b.roofTurn ? -0.12 * b.w : along * b.w, lz = b.roofTurn ? along * b.d : -0.12 * b.d;
      const sn = Math.sin(b.yaw), cs = Math.cos(b.yaw);
      const h = b.roofH * 0.62 + 0.95;
      list.push({ x: b.x + cs * lx + sn * lz, z: b.z - sn * lx + cs * lz, y: b.y0 + b.h + b.roofH * 0.35 + h / 2, yaw: b.yaw, h, c: (b.seed * 3.1) % 1 });
    }
    if (list.length) {
      const geo = new THREE.BoxGeometry(1, 1, 1);
      const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9 });
      const mesh = new THREE.InstancedMesh(geo, mat, list.length);
      list.forEach((c, i) => {
        q.setFromAxisAngle(up, c.yaw);
        mesh.setMatrixAt(i, m4.compose(pv.set(c.x, c.y, c.z), q, sv.set(0.55, c.h, 0.7)));
        mesh.setColorAt(i, col.setHex(0xb85a3e).multiplyScalar(0.9 + c.c * 0.25));
      });
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      mesh.castShadow = opts.shadows;
      mesh.frustumCulled = false;
      mesh.name = 'fabric-chimneys';
      group.add(mesh);
      disposers.push(() => { geo.dispose(); mat.dispose(); mesh.dispose(); });
    }
  }

  // ---------------- awnings (shopfronts + market stalls)
  {
    const items: { x: number; y: number; z: number; yaw: number; w: number; d: number; c: number }[] = [];
    for (const b of plan.bldgs) {
      if (b.awning < 0) continue;
      items.push({ x: b.x + Math.sin(b.yaw) * (b.d / 2), y: b.y0 + 1.95, z: b.z + Math.cos(b.yaw) * (b.d / 2), yaw: b.yaw, w: b.w * 0.8, d: 0.95, c: AWNING_PALETTE[b.awning % AWNING_PALETTE.length]! });
    }
    for (const s of plan.stalls) items.push({ x: s.x, y: s.y + 1.25, z: s.z, yaw: s.yaw, w: 2.8, d: 1.6, c: AWNING_PALETTE[s.color % AWNING_PALETTE.length]! });
    if (items.length) {
      const geo = awningGeometry();
      const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.72, side: THREE.DoubleSide });
      const mesh = new THREE.InstancedMesh(geo, mat, items.length);
      items.forEach((a, i) => {
        q.setFromAxisAngle(up, a.yaw);
        mesh.setMatrixAt(i, m4.compose(pv.set(a.x, a.y, a.z), q, sv.set(a.w, 1, a.d)));
        mesh.setColorAt(i, col.setHex(a.c));
      });
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      mesh.castShadow = false;
      mesh.frustumCulled = false;
      mesh.name = 'fabric-awnings';
      group.add(mesh);
      disposers.push(() => { geo.dispose(); mat.dispose(); mesh.dispose(); });
    }
  }

  // ---------------- street lamps
  if (plan.lamps.length) {
    const geo = lampGeometry();
    const mat = makeLampMaterial(U);
    const info = new Float32Array(plan.lamps.length * 4);
    const mesh = new THREE.InstancedMesh(geo, mat, plan.lamps.length);
    plan.lamps.forEach((l, i) => {
      q.setFromAxisAngle(up, ((i * 2.399963) % (Math.PI * 2)));
      mesh.setMatrixAt(i, m4.compose(pv.set(l.x, 0.13, l.z), q, sv.set(1, 1, 1)));
      info[i * 4] = l.dist;
    });
    geo.setAttribute('aInfo', new THREE.InstancedBufferAttribute(info, 4));
    mesh.instanceMatrix.needsUpdate = true;
    mesh.frustumCulled = false;
    mesh.name = 'fabric-lamps';
    group.add(mesh);
    disposers.push(() => { geo.dispose(); mat.dispose(); mesh.dispose(); });
  }

  // ---------------- paving
  {
    const pb = new PaveBuf();
    for (const qd of plan.quads) pb.flat(qd.p, qd.y, qd.kind, qd.tint);
    for (const d of plan.disks) pb.disk(d.x, d.z, d.r, d.y, d.kind);
    for (const c of plan.curbs) {
      pb.quad([[c.a.x, c.y0, c.a.z], [c.b.x, c.y0, c.b.z], [c.b.x, c.y1, c.b.z], [c.a.x, c.y1, c.a.z]], 9, 0, [c.n.x, 0, c.n.z]);
    }
    for (const p of plan.fountains) pb.disk(p.x, p.z, 2.3, 0.52, 11, 20);
    // bridge decks
    for (const br of plan.bridges) {
      const bp = bridgeProfile(br.a, br.b);
      const ax = Math.cos(bp.yaw), az = -Math.sin(bp.yaw);
      const bx = Math.sin(bp.yaw), bz = Math.cos(bp.yaw);
      const W = (s: number, y: number, z: number): V3 => [bp.mx + ax * s + bx * z, y, bp.mz + az * s + bz * z];
      for (let j = 0; j < bp.pts.length - 1; j++) {
        const s0 = bp.pts[j]![0], s1 = bp.pts[j + 1]![0];
        const y0 = bp.pts[j]![1] + 0.03, y1 = bp.pts[j + 1]![1] + 0.03;
        pb.quad([W(s0, y0, -1.9), W(s1, y1, -1.9), W(s1, y1, 1.9), W(s0, y0, 1.9)], 10, j / 40);
        pb.quad([W(s0, y0 + 0.01, -2.65), W(s1, y1 + 0.01, -2.65), W(s1, y1 + 0.01, -1.9), W(s0, y0 + 0.01, -1.9)], 2, 0);
        pb.quad([W(s0, y0 + 0.01, 1.9), W(s1, y1 + 0.01, 1.9), W(s1, y1 + 0.01, 2.65), W(s0, y0 + 0.01, 2.65)], 2, 0);
      }
    }
    const geo = pb.build();
    const mat = makePavingMaterial(U);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    mesh.name = 'fabric-paving';
    group.add(mesh);
    disposers.push(() => { geo.dispose(); mat.dispose(); });
  }

  // ---------------- masonry
  {
    const parts: THREE.BufferGeometry[] = [];
    const tb = new TriBuf();
    const stone = 0xe1cfa6, stoneDark = 0xb9a888, cope = 0xeadbb8;
    // quay walls + coping
    for (const qs of plan.quays) {
      for (let j = 0; j < qs.wall.length - 1; j++) {
        const a = qs.wall[j]!, b = qs.wall[j + 1]!;
        const e0 = qs.edge[j]!, e1 = qs.edge[j + 1]!;
        // unit direction away from the water at both ends
        const ox0 = e0.x - a.x, oz0 = e0.z - a.z, ol0 = Math.hypot(ox0, oz0) || 1;
        const ox1 = e1.x - b.x, oz1 = e1.z - b.z, ol1 = Math.hypot(ox1, oz1) || 1;
        const t0 = Math.min(0.55, ol0 * 0.25), t1 = Math.min(0.55, ol1 * 0.25);
        const ia: V3 = [a.x + (ox0 / ol0) * t0, 0.4, a.z + (oz0 / ol0) * t0], ib: V3 = [b.x + (ox1 / ol1) * t1, 0.4, b.z + (oz1 / ol1) * t1];
        const tone = j % 2 ? stone : 0xdac79c;
        // river-facing wall (normal towards the water = away from the land side)
        tb.inside = [a.x + ox0 / ol0 * 3, -1, a.z + oz0 / ol0 * 3];
        tb.quad([a.x, -1.8, a.z], [b.x, -1.8, b.z], [b.x, 0.4, b.z], [a.x, 0.4, a.z], tone);
        // coping top (normal up)
        tb.inside = [a.x, -1, a.z];
        tb.quad([a.x, 0.4, a.z], [b.x, 0.4, b.z], ib, ia, cope);
        // coping inner face (normal towards the land)
        tb.inside = [a.x - ox0 / ol0 * 3, 0.3, a.z - oz0 / ol0 * 3];
        tb.quad([ia[0], 0.4, ia[2]], [ib[0], 0.4, ib[2]], [ib[0], 0.2, ib[2]], [ia[0], 0.2, ia[2]], stoneDark);
      }
    }
    // bridges
    for (const br of plan.bridges) parts.push(...bridgeParts(br.a, br.b, br.width));
    // fountains
    for (const p of plan.fountains) {
      const basin = new THREE.LatheGeometry([new THREE.Vector2(0.01, 0.12), new THREE.Vector2(2.75, 0.12), new THREE.Vector2(2.75, 0.8), new THREE.Vector2(2.42, 0.8), new THREE.Vector2(2.42, 0.45), new THREE.Vector2(0.01, 0.45)], 24);
      basin.translate(p.x, 0, p.z);
      parts.push(colorize(basin, 0xe9dcbc, 0.06));
      const col1 = new THREE.LatheGeometry([new THREE.Vector2(0.01, 0.45), new THREE.Vector2(0.5, 0.45), new THREE.Vector2(0.36, 1.1), new THREE.Vector2(0.24, 1.7), new THREE.Vector2(0.01, 1.7)], 12);
      col1.translate(p.x, 0, p.z);
      parts.push(colorize(col1, 0xe9dcbc));
      const bowl = new THREE.LatheGeometry([new THREE.Vector2(0.01, 1.55), new THREE.Vector2(1.25, 1.85), new THREE.Vector2(1.15, 1.9), new THREE.Vector2(0.01, 1.72)], 16);
      bowl.translate(p.x, 0, p.z);
      parts.push(colorize(bowl, 0xf1e6c8));
      const top = new THREE.SphereGeometry(0.28, 10, 8);
      top.translate(p.x, 2.15, p.z);
      parts.push(colorize(top, 0x4fd2d6));
    }
    // landmarks: stadium, station extras
    for (const lm of plan.landmarks) {
      if (lm.kind === 'stadium') parts.push(...stadiumParts(lm.x, lm.z, lm.yaw));
      else if (lm.kind === 'station') parts.push(...stationParts(lm.x, lm.z, lm.yaw, lm.a, lm.b));
    }
    const tbGeo = tb.build();
    tbGeo.deleteAttribute('uv');
    parts.push(tbGeo);
    const clean = parts.map((g) => {
      const ng = g.index ? g.toNonIndexed() : g;
      for (const k of Object.keys(ng.attributes)) if (k !== 'position' && k !== 'normal' && k !== 'color') ng.deleteAttribute(k);
      return ng;
    });
    const merged = mergeGeometries(clean, false);
    for (const g of parts) g.dispose();
    if (merged) {
      const mat = makeMasonryMaterial(U);
      const mesh = new THREE.Mesh(merged, mat);
      mesh.castShadow = opts.shadows;
      mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      mesh.name = 'fabric-masonry';
      group.add(mesh);
      disposers.push(() => { merged.dispose(); mat.dispose(); });
    }
  }

  // ---------------- clock faces
  if (plan.clocks.length) {
    const tb = new TriBuf();
    tb.inside = [0, 0, -1];
    const seg = 20;
    for (let i = 0; i < seg; i++) {
      const a0 = (i / seg) * Math.PI * 2, a1 = ((i + 1) / seg) * Math.PI * 2;
      tb.tri([0, 0, 0], [Math.cos(a0) * 0.82, Math.sin(a0) * 0.82, 0], [Math.cos(a1) * 0.82, Math.sin(a1) * 0.82, 0], 0xfff6df, 0, true);
      tb.quad([Math.cos(a0) * 0.82, Math.sin(a0) * 0.82, 0.01], [Math.cos(a1) * 0.82, Math.sin(a1) * 0.82, 0.01], [Math.cos(a1), Math.sin(a1), 0.01], [Math.cos(a0), Math.sin(a0), 0.01], 0xd9a63a, 0, true);
    }
    tb.quad([-0.07, 0, 0.02], [0.07, 0, 0.02], [0.07, 0.62, 0.02], [-0.07, 0.62, 0.02], 0x5b3b24, 0, true);
    tb.quad([0, -0.06, 0.02], [0.46, -0.06, 0.02], [0.46, 0.06, 0.02], [0, 0.06, 0.02], 0x5b3b24, 0, true);
    const geo = tb.build();
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, side: THREE.DoubleSide });
    const mesh = new THREE.InstancedMesh(geo, mat, plan.clocks.length);
    plan.clocks.forEach((c, i) => {
      q.setFromAxisAngle(up, c.yaw);
      mesh.setMatrixAt(i, m4.compose(pv.set(c.x, c.y, c.z), q, sv.set(c.r, c.r, c.r)));
    });
    mesh.instanceMatrix.needsUpdate = true;
    mesh.frustumCulled = false;
    mesh.name = 'fabric-clocks';
    group.add(mesh);
    disposers.push(() => { geo.dispose(); mat.dispose(); mesh.dispose(); });
  }

  // ---------------- boats
  let boatMesh: THREE.InstancedMesh | null = null;
  const boatPos = { x: 0, z: 0, heading: 0 };
  const boatA: number[] = plan.boats.map((b) => b.a);
  if (plan.boats.length) {
    const tb = new TriBuf();
    tb.inside = [0, 0.3, 0];
    const hull = (z0: number, z1: number, w0: number, w1: number, y0: number, y1: number, c: number) => {
      const A: V3[] = [[-w0 / 2, y0, z0], [w0 / 2, y0, z0], [w1 / 2, y0, z1], [-w1 / 2, y0, z1]];
      const B: V3[] = [[-w0 / 2 * 1.25, y1, z0], [w0 / 2 * 1.25, y1, z0], [w1 / 2 * 1.25, y1, z1], [-w1 / 2 * 1.25, y1, z1]];
      for (let i = 0; i < 4; i++) { const j = (i + 1) % 4; tb.quad(A[i]!, A[j]!, B[j]!, B[i]!, c, 0); }
      tb.quad(B[0]!, B[1]!, B[2]!, B[3]!, 0xf4e8cf, 0);
    };
    hull(-1.8, 0.9, 1.3, 1.4, -0.1, 0.5, 0xff6a5e);
    hull(0.9, 2.3, 1.4, 0.05, -0.1, 0.5, 0xff6a5e);
    tb.inside = [0, 0.9, -0.3];
    tb.box(0, 0.95, -0.4, 1.0, 0.8, 1.7, 0xfff3dc, 0);
    tb.box(0, 1.42, -0.4, 1.25, 0.12, 1.95, 0x1fc2c9, 0);
    const geo = tb.build();
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55 });
    boatMesh = new THREE.InstancedMesh(geo, mat, plan.boats.length);
    boatMesh.frustumCulled = false;
    boatMesh.castShadow = false;
    boatMesh.name = 'fabric-boats';
    const tints = [0xffffff, 0xffe6c8, 0xd8fbff, 0xfff1b0];
    plan.boats.forEach((b, i) => boatMesh!.setColorAt(i, col.setHex(tints[b.kind % 4]!)));
    if (boatMesh.instanceColor) boatMesh.instanceColor.needsUpdate = true;
    group.add(boatMesh);
    disposers.push(() => { geo.dispose(); mat.dispose(); boatMesh?.dispose(); });
  }

  return {
    group,
    uniforms: U,
    update(dt, time) {
      U.uTime.value = time;
      if (boatMesh) {
        const R = plan.riverRange;
        for (let i = 0; i < plan.boats.length; i++) {
          const b = plan.boats[i]!;
          let a = boatA[i]! + b.speed * dt;
          if (a > R) a = -R; else if (a < -R) a = R;
          boatA[i] = a;
          plan.riverAt(a, b.lane, boatPos);
          const heading = boatPos.heading + (b.speed < 0 ? Math.PI : 0);
          q.setFromAxisAngle(up, heading);
          m4.compose(pv.set(boatPos.x, -0.45 + Math.sin(time * 1.3 + b.phase) * 0.05, boatPos.z), q, sv.set(1, 1, 1));
          boatMesh.setMatrixAt(i, m4);
        }
        boatMesh.instanceMatrix.needsUpdate = true;
      }
    },
    dispose() {
      for (const d of disposers) d();
      group.clear();
    },
  };
}

// ------------------------------------------------------------------ bridges
function bridgeProfile(a: Vec2, b: Vec2): { mx: number; mz: number; yaw: number; L: number; pts: [number, number][]; top: (s: number) => number } {
  const dx = b.x - a.x, dz = b.z - a.z;
  const L = Math.hypot(dx, dz);
  const yaw = Math.atan2(-dz, dx);
  const top = (s: number): number => 0.17 + 2.5 * (1 - smooth(0.12, 1.0, Math.min(1, Math.abs(s) / (L / 2))));
  const Lh = L / 2 + 1.6;
  const pts: [number, number][] = [];
  const n = Math.ceil((2 * Lh) / 1.6);
  for (let i = 0; i <= n; i++) { const s = -Lh + (2 * Lh * i) / n; pts.push([s, top(s)]); }
  return { mx: (a.x + b.x) / 2, mz: (a.z + b.z) / 2, yaw, L, pts, top };
}

function bridgeParts(a: Vec2, b: Vec2, width: number): THREE.BufferGeometry[] {
  const bp = bridgeProfile(a, b);
  const out: THREE.BufferGeometry[] = [];
  const Lh = bp.L / 2 + 1.6;
  const shape = new THREE.Shape();
  shape.moveTo(-Lh, -3.6);
  shape.lineTo(Lh, -3.6);
  for (let i = bp.pts.length - 1; i >= 0; i--) shape.lineTo(bp.pts[i]![0], bp.pts[i]![1] - 0.02);
  shape.lineTo(-Lh, -3.6);
  const water = bp.L * 0.36; // visible water half-span along the bridge
  const aw = (2 * water + 1.0 - 3.2) / 3;
  for (let k = -1; k <= 1; k++) {
    const c = k * (aw + 1.6), half = aw / 2;
    const spring = -0.5;
    const crown = Math.min(bp.top(c) - 1.15, spring + 2.3);
    const rise = Math.max(0.7, crown - spring);
    const h = new THREE.Path();
    h.moveTo(c - half, -3.4);
    h.lineTo(c - half, spring);
    const segs = 14;
    for (let i = 1; i <= segs; i++) {
      const t = Math.PI - (i / segs) * Math.PI;
      h.lineTo(c + half * Math.cos(t), spring + rise * Math.sin(t));
    }
    h.lineTo(c + half, -3.4);
    h.lineTo(c - half, -3.4);
    shape.holes.push(h);
  }
  const ex = new THREE.ExtrudeGeometry(shape, { depth: width, bevelEnabled: false, curveSegments: 4, steps: 1 });
  ex.translate(0, 0, -width / 2);
  ex.rotateY(bp.yaw);
  ex.translate(bp.mx, 0, bp.mz);
  out.push(colorize(ex, 0xe2cda3, 0.05));
  // parapets + corner posts
  const tb = new TriBuf();
  tb.xf = new THREE.Matrix4().compose(new THREE.Vector3(bp.mx, 0, bp.mz), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), bp.yaw), new THREE.Vector3(1, 1, 1));
  for (const side of [-1, 1]) {
    const zc = side * (width / 2 - 0.2);
    for (let j = 0; j < bp.pts.length - 1; j++) {
      const s0 = bp.pts[j]![0], s1 = bp.pts[j + 1]![0], y0 = bp.pts[j]![1], y1 = bp.pts[j + 1]![1];
      const cx = (s0 + s1) / 2, cy = (y0 + y1) / 2 + 0.38;
      tb.inside = [cx, cy, zc];
      const hw = 0.19;
      const tone = j % 2 ? 0xeedfba : 0xe6d4aa;
      tb.quad([s0, y0, zc + hw], [s1, y1, zc + hw], [s1, y1 + 0.78, zc + hw], [s0, y0 + 0.78, zc + hw], tone);
      tb.quad([s1, y1, zc - hw], [s0, y0, zc - hw], [s0, y0 + 0.78, zc - hw], [s1, y1 + 0.78, zc - hw], tone);
      tb.quad([s0, y0 + 0.78, zc + hw], [s1, y1 + 0.78, zc + hw], [s1, y1 + 0.78, zc - hw], [s0, y0 + 0.78, zc - hw], 0xf2e6c6);
    }
    for (let j = 0; j < bp.pts.length; j += 6) {
      const s = bp.pts[j]![0], y = bp.pts[j]![1];
      tb.inside = [s, y + 0.6, zc];
      tb.box(s, y + 0.55, zc, 0.5, 1.3, 0.5, 0xd9c590);
      tb.box(s, y + 1.3, zc, 0.62, 0.14, 0.62, 0xf2e6c6);
    }
  }
  const pg = tb.build();
  pg.deleteAttribute('uv');
  out.push(pg);
  return out;
}

// ------------------------------------------------------------------ stadium / station
function stadiumParts(x: number, z: number, yaw: number): THREE.BufferGeometry[] {
  const out: THREE.BufferGeometry[] = [];
  const ring = (ox: number, oz: number, ix: number, iz: number, h: number, hex: number) => {
    const s = new THREE.Shape();
    s.absellipse(0, 0, ox, oz, 0, Math.PI * 2, false, 0);
    const hole = new THREE.Path();
    hole.absellipse(0, 0, ix, iz, 0, Math.PI * 2, true, 0);
    s.holes.push(hole);
    const g = new THREE.ExtrudeGeometry(s, { depth: h, bevelEnabled: false, curveSegments: 28 });
    g.rotateX(-Math.PI / 2);
    g.rotateY(yaw);
    g.translate(x, 0.1, z);
    out.push(colorize(g, hex, 0.04));
  };
  ring(17, 12.5, 15, 10.6, 5.0, 0xf0b58a);
  ring(15, 10.6, 13, 8.8, 3.4, 0xe9a27a);
  ring(13, 8.8, 11, 7, 1.9, 0xdf8f6c);
  // pitch + track
  const track = new THREE.Shape();
  track.absellipse(0, 0, 11, 7, 0, Math.PI * 2, false, 0);
  const tg = new THREE.ShapeGeometry(track, 28);
  tg.rotateX(-Math.PI / 2);
  tg.rotateY(yaw);
  tg.translate(x, 0.16, z);
  out.push(colorize(tg, 0xd9704f));
  const pitch = new THREE.Shape();
  pitch.absellipse(0, 0, 9.2, 5.3, 0, Math.PI * 2, false, 0);
  const pg = new THREE.ShapeGeometry(pitch, 28);
  pg.rotateX(-Math.PI / 2);
  pg.rotateY(yaw);
  pg.translate(x, 0.2, z);
  out.push(colorize(pg, 0x5fcf55));
  const tb = new TriBuf();
  tb.xf = new THREE.Matrix4().compose(new THREE.Vector3(x, 0, z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw), new THREE.Vector3(1, 1, 1));
  tb.inside = [0, 0.3, 0];
  tb.box(0, 0.22, 0, 0.18, 0.02, 10.4, 0xffffff);
  tb.box(0, 0.22, 0, 18, 0.02, 0.18, 0xffffff);
  for (const [mx, mz] of [[-15.5, -11], [15.5, -11], [-15.5, 11], [15.5, 11]] as const) {
    tb.inside = [mx, 5, mz];
    tb.box(mx, 5, mz, 0.4, 10, 0.4, 0xc9d4d8);
    tb.box(mx, 10.2, mz, 2.2, 0.8, 0.5, 0xffe9a8);
  }
  const g = tb.build();
  g.deleteAttribute('uv');
  out.push(g);
  return out;
}

function stationParts(x: number, z: number, yaw: number, w: number, d: number): THREE.BufferGeometry[] {
  const tb = new TriBuf();
  tb.xf = new THREE.Matrix4().compose(new THREE.Vector3(x, 0, z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw), new THREE.Vector3(1, 1, 1));
  const R = 4.6, Lx = w * 0.92, cz = -d * 0.2;
  tb.inside = [0, 0.5, cz];
  const seg = 12, ribs = 8;
  for (let r = 0; r < ribs; r++) {
    const x0 = -Lx / 2 + (Lx * r) / ribs, x1 = -Lx / 2 + (Lx * (r + 1)) / ribs;
    for (let i = 0; i < seg; i++) {
      const t0 = (i / seg) * Math.PI, t1 = ((i + 1) / seg) * Math.PI;
      const p0: V3 = [x0, Math.sin(t0) * R + 0.5, cz + Math.cos(t0) * R], p1: V3 = [x1, Math.sin(t0) * R + 0.5, cz + Math.cos(t0) * R];
      const p2: V3 = [x1, Math.sin(t1) * R + 0.5, cz + Math.cos(t1) * R], p3: V3 = [x0, Math.sin(t1) * R + 0.5, cz + Math.cos(t1) * R];
      tb.quad(p0, p1, p2, p3, r % 2 ? 0x8fe3da : 0x7bd7cf);
    }
  }
  tb.inside = [0, 0.2, cz];
  tb.box(0, 0.25, cz, Lx, 0.35, 8.6, 0xd6c8a6);
  for (const rz of [-1.8, 1.8]) {
    tb.inside = [0, 0.1, cz + rz];
    tb.box(0, 0.12, cz + rz - 0.55, Lx, 0.08, 0.1, 0x77777a);
    tb.box(0, 0.12, cz + rz + 0.55, Lx, 0.08, 0.1, 0x77777a);
  }
  const g = tb.build();
  g.deleteAttribute('uv');
  return [g];
}
