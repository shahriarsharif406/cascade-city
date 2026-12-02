/** Plan route preview: raised, flowing arc tubes per crew job + order badges. A = cyan, B = coral, single = turquoise/gold. */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { PlanPreview, Vec2 } from '../contracts';

type Slot = 'a' | 'b' | 'single';
// A is always cyan, B always coral (one hue per slot so the two plans never blend in the compare view).
const FAMILY: Record<Slot, readonly number[]> = {
  a: [0x00c8e0, 0x00b4d8, 0x14d4ec, 0x00a8c8],
  b: [0xff4f5a, 0xff6a4f, 0xf2405a, 0xff5e62],
  single: [0x12d9a8, 0xffb020, 0x00c2d1, 0xff8a3d],
};
const VERT = /* glsl */ `
attribute vec3 aCol; varying vec3 vC; varying vec2 vUv;
#include <fog_pars_vertex>
void main(){ vC = aCol; vUv = uv; vec4 mvPosition = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`;
const FRAG = /* glsl */ `
varying vec3 vC; varying vec2 vUv; uniform float uTime;
void main(){
  // uv.x = arc length in world units: bright dashes flow from the depot toward each job
  float dash = smoothstep(0.3, 0.5, fract(vUv.x / 7.0 - uTime * 0.8));
  gl_FragColor = vec4(mix(vC * 0.78, vC * 1.18 + 0.08, dash), 1.0);
  #include <colorspace_fragment>
}`;
/** Raised arc between two ground points (crew route): visible from any camera angle, above the buildings. */
function arcTube(a: Vec2, b: Vec2, lift: number, radius: number): THREE.BufferGeometry {
  const d = Math.hypot(b.x - a.x, b.z - a.z);
  const h = lift + d * 0.16;
  const curve = new THREE.QuadraticBezierCurve3(
    new THREE.Vector3(a.x, 2, a.z),
    new THREE.Vector3((a.x + b.x) / 2, h * 2 - 2, (a.z + b.z) / 2),
    new THREE.Vector3(b.x, 2, b.z),
  );
  const seg = Math.max(12, Math.min(64, Math.round(d / 4)));
  const g = new THREE.TubeGeometry(curve, seg, radius, 6, false);
  const len = curve.getLength();
  const uv = g.attributes['uv'] as THREE.BufferAttribute;
  for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) * len);
  return g;
}

export class Routes {
  readonly group = new THREE.Group();
  private readonly slots = new Map<Slot, THREE.Group>();
  private readonly mat: THREE.ShaderMaterial;
  private readonly badgeCache = new Map<string, THREE.SpriteMaterial>();

  constructor(
    private readonly depot: Vec2,
    private readonly posOf: (id: string) => Vec2 | null,
    private readonly topOf: (id: string) => number,
  ) {
    this.group.name = 'routes';
    this.mat = new THREE.ShaderMaterial({
      uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib['fog']!, { uTime: { value: 0 } }]),
      vertexShader: VERT, fragmentShader: FRAG, fog: false, toneMapped: false,
    });
  }

  set(preview: PlanPreview | null, slot: Slot): void {
    const old = this.slots.get(slot);
    if (old) {
      this.group.remove(old);
      old.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.isMesh) m.geometry.dispose();
      });
      this.slots.delete(slot);
    }
    if (!preview) return;
    const g = new THREE.Group();
    const byCrew = new Map<string, { nodeId: string; idx: number }[]>();
    for (const a of preview.assignments) {
      if (a.skipped) continue;
      let l = byCrew.get(a.crewId);
      if (!l) byCrew.set(a.crewId, (l = []));
      l.push({ nodeId: a.nodeId, idx: a.actionIndex });
    }
    const fam = FAMILY[slot];
    const geos: THREE.BufferGeometry[] = [];
    let ci = 0;
    for (const [, list] of [...byCrew.entries()].sort((x, y) => (x[0] < y[0] ? -1 : 1))) {
      list.sort((p, q) => p.idx - q.idx);
      const color = new THREE.Color(fam[ci % fam.length]!);
      ci++;
      let prev: Vec2 = this.depot;
      for (const step of list) {
        const p = this.posOf(step.nodeId);
        if (!p) continue;
        const geo = arcTube(prev, p, this.topOf(step.nodeId) + (slot === 'b' ? 9 : slot === 'a' ? 4 : 6), slot === 'single' ? 0.75 : 0.85);
        const n = (geo.attributes['position'] as THREE.BufferAttribute).count;
        const col = new Float32Array(n * 3);
        for (let i = 0; i < n; i++) {
          col[i * 3] = color.r; col[i * 3 + 1] = color.g; col[i * 3 + 2] = color.b;
        }
        geo.setAttribute('aCol', new THREE.BufferAttribute(col, 3));
        geo.deleteAttribute('normal');
        geos.push(geo);
        prev = p;
        if (typeof document !== 'undefined') {
          const sp = new THREE.Sprite(this.badge(`${slot === 'single' ? '' : slot.toUpperCase()}${step.idx + 1}`, fam[0]!));
          sp.position.set(p.x + (slot === 'b' ? 3 : slot === 'a' ? -3 : 0), this.topOf(step.nodeId) + 9, p.z);
          sp.scale.set(6.2, 6.2, 1);
          sp.renderOrder = 8;
          g.add(sp);
        }
      }
    }
    if (geos.length) {
      const merged = mergeGeometries(geos, false);
      if (merged) {
        const mesh = new THREE.Mesh(merged, this.mat);
        mesh.frustumCulled = false;
        mesh.renderOrder = 7;
        g.add(mesh);
      }
      for (const x of geos) x.dispose();
    }
    this.slots.set(slot, g);
    this.group.add(g);
  }

  private badge(label: string, hex: number): THREE.SpriteMaterial {
    const key = `${label}:${hex}`;
    let m = this.badgeCache.get(key);
    if (m) return m;
    const c = document.createElement('canvas');
    c.width = c.height = 96;
    const ctx = c.getContext('2d');
    if (ctx) {
      ctx.fillStyle = '#' + hex.toString(16).padStart(6, '0');
      ctx.beginPath();
      ctx.arc(48, 48, 40, 0, Math.PI * 2);
      ctx.fill();
      ctx.lineWidth = 6;
      ctx.strokeStyle = 'rgba(255,250,240,0.95)';
      ctx.stroke();
      ctx.fillStyle = '#fffaf0';
      ctx.font = `800 ${label.length > 2 ? 34 : 42}px system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, 48, 52);
    }
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    m = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false, toneMapped: false, fog: false });
    this.badgeCache.set(key, m);
    return m;
  }

  update(time: number): void {
    this.mat.uniforms['uTime']!.value = time;
  }

  dispose(): void {
    for (const s of [...this.slots.keys()]) this.set(null, s);
    this.mat.dispose();
    for (const m of this.badgeCache.values()) {
      m.map?.dispose();
      m.dispose();
    }
  }
}
