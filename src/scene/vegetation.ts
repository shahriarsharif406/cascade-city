/** Instanced trees: three species merged from solid parts (trunk + layered crowns), vertex-coloured. */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { TreeInst } from './layout';

function paint(g: THREE.BufferGeometry, bottom: number, top: number, y0: number, y1: number): THREE.BufferGeometry {
  const pos = g.attributes['position'] as THREE.BufferAttribute;
  const cb = new THREE.Color(bottom), ct = new THREE.Color(top), c = new THREE.Color();
  const arr = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const t = Math.min(1, Math.max(0, (pos.getY(i) - y0) / (y1 - y0)));
    c.copy(cb).lerp(ct, t);
    arr[i * 3] = c.r;
    arr[i * 3 + 1] = c.g;
    arr[i * 3 + 2] = c.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  return g;
}
function at(g: THREE.BufferGeometry, x: number, y: number, z: number, sx = 1, sy = 1, sz = 1): THREE.BufferGeometry {
  g.scale(sx, sy, sz);
  g.translate(x, y, z);
  return g;
}
function merge(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const m = mergeGeometries(parts.map((g) => (g.index ? g.toNonIndexed() : g)), false);
  if (!m) throw new Error('[scene] tree merge failed');
  for (const p of parts) p.dispose();
  return m;
}

export function treeGeometries(detail: 0 | 1 | 2 = 2): THREE.BufferGeometry[] {
  const cone = detail === 2 ? 14 : detail === 1 ? 9 : 7;
  const trunk = (h: number, r: number) => paint(new THREE.CylinderGeometry(r * 0.7, r, h, detail === 2 ? 7 : 5).translate(0, h / 2, 0), 0x6b4a32, 0x8a6240, 0, h);
  const ico = (r: number) => new THREE.IcosahedronGeometry(r, detail);
  // 0: broadleaf, three overlapping rounded crowns
  const broad = merge([
    trunk(1.5, 0.22),
    paint(at(ico(1.55), 0, 2.6, 0, 1, 0.88, 1), 0x4f9d48, 0x8fcf5a, 1.2, 4.2),
    paint(at(ico(1.1), 0.9, 3.0, 0.3, 1, 0.9, 1), 0x58a84c, 0x9ad65f, 1.8, 4.2),
    paint(at(ico(1.0), -0.7, 3.2, -0.5, 1, 0.9, 1), 0x58a84c, 0xa3da62, 2.0, 4.4),
  ]);
  // 1: conifer, stacked cones
  const conifer = merge([
    trunk(1.0, 0.2),
    paint(new THREE.ConeGeometry(1.5, 2.4, cone).translate(0, 2.0, 0), 0x2f8a52, 0x57b16a, 0.8, 3.2),
    paint(new THREE.ConeGeometry(1.2, 2.2, cone).translate(0, 3.2, 0), 0x358f56, 0x61b96d, 2.0, 4.4),
    paint(new THREE.ConeGeometry(0.85, 2.0, cone).translate(0, 4.4, 0), 0x3b9a5a, 0x6cc374, 3.2, 5.4),
  ]);
  // 2: slender golden-lime tree
  const slim = merge([
    trunk(1.2, 0.18),
    paint(at(ico(1.0), 0, 3.0, 0, 0.85, 1.9, 0.85), 0x7cb64a, 0xd7e068, 1.0, 5.0),
  ]);
  return [broad, conifer, slim];
}

export function buildTrees(trees: readonly TreeInst[], shadows: boolean, detail: 0 | 1 | 2 = 2): { group: THREE.Group; dispose(): void } {
  const group = new THREE.Group();
  group.name = 'trees';
  const geos = treeGeometries(detail);
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, metalness: 0 });
  const buckets: TreeInst[][] = [[], [], []];
  for (const t of trees) buckets[t.species]!.push(t);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), s = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
  const c = new THREE.Color();
  const meshes: THREE.InstancedMesh[] = [];
  buckets.forEach((list, sp) => {
    if (list.length === 0) return;
    const im = new THREE.InstancedMesh(geos[sp]!, mat, list.length);
    list.forEach((t, i) => {
      q.setFromAxisAngle(up, t.rot);
      p.set(t.x, t.y, t.z);
      s.setScalar(t.s * 1.05);
      im.setMatrixAt(i, m.compose(p, q, s));
      c.setRGB(0.88 + t.tint * 0.3, 0.93 + (1 - t.tint) * 0.12, 0.8 + t.tint * 0.22);
      im.setColorAt(i, c);
    });
    im.instanceMatrix.needsUpdate = true;
    if (im.instanceColor) im.instanceColor.needsUpdate = true;
    im.castShadow = shadows;
    im.receiveShadow = true;
    im.frustumCulled = false;
    im.name = `trees-${sp}`;
    group.add(im);
    meshes.push(im);
  });
  return {
    group,
    dispose() {
      for (const g of geos) g.dispose();
      mat.dispose();
      for (const im of meshes) im.dispose();
    },
  };
}
