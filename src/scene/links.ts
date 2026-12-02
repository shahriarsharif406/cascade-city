/**
 * Dependency arcs (one merged geometry) with per-edge animated pulses. Pulses are cosmetic; the persistent
 * look (dead links tinted coral) follows provider state via setProviderDead().
 */
import * as THREE from 'three';
import type { CityGraph, NodeId, ResourceType } from '../contracts';
import type { NodeView } from './nodeView';
import { RESOURCE_HEX } from './palette';

export interface Edge {
  readonly from: NodeId;
  readonly to: NodeId;
  readonly resource: ResourceType;
  readonly index: number;
}

const SEG = 22;
const RAD = 3;
const VERTS_PER_EDGE = (SEG + 1) * (RAD + 1);

const VERT = /* glsl */ `
attribute float aT; attribute vec3 aCol; attribute vec3 aAnim; attribute vec3 aPulseCol;
varying float vT; varying vec3 vCol; varying vec3 vAnim; varying vec3 vPc;
#include <fog_pars_vertex>
void main(){
  vT = aT; vCol = aCol; vAnim = aAnim; vPc = aPulseCol;
  vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`;
const FRAG = /* glsl */ `
varying float vT; varying vec3 vCol; varying vec3 vAnim; varying vec3 vPc;
uniform float uBase; uniform float uVisible;
#include <fog_pars_fragment>
void main(){
  float head = vAnim.x, glow = vAnim.y, dead = vAnim.z;
  float d = vT - head;
  float core = exp(-d * d * 520.0) * step(0.0, head) * step(head, 1.2);
  float tail = exp(-max(-d, 0.0) * 9.0) * step(d, 0.0) * step(0.0, head) * step(head, 1.05) * 0.35;
  vec3 base = mix(vCol, vec3(1.0, 0.45, 0.42), dead * 0.8);
  float a = uBase * (0.55 + 0.45 * dead) + glow * 0.5;
  vec3 col = mix(base, vPc, clamp(core + tail, 0.0, 1.0));
  col = mix(col, vec3(1.0), core * 0.45);
  a = clamp(a + core * 1.1 + tail * 0.6, 0.0, 1.0) * uVisible;
  gl_FragColor = vec4(col, a);
  #include <colorspace_fragment>
  #include <fog_fragment>
}`;

interface Pulse {
  edge: number;
  start: number;
  dur: number;
  color: THREE.Color;
}

export class Links {
  readonly mesh: THREE.Mesh;
  readonly edges: Edge[] = [];
  private readonly byKey = new Map<string, number>();
  private readonly inbound = new Map<NodeId, number[]>();
  private readonly anim: THREE.BufferAttribute;
  private readonly pulseCol: THREE.BufferAttribute;
  private readonly material: THREE.ShaderMaterial;
  private readonly pulses: Pulse[] = [];
  private readonly dead: Uint8Array;
  private dirty = true;
  private readonly curvePts: THREE.Vector3[][] = [];
  readonly orbs: THREE.InstancedMesh;
  private readonly mtx = new THREE.Matrix4();
  private readonly quat = new THREE.Quaternion();
  private readonly vp = new THREE.Vector3();
  private readonly vs = new THREE.Vector3();

  constructor(city: CityGraph, views: ReadonlyMap<NodeId, NodeView>) {
    const pos: number[] = [], t: number[] = [], col: number[] = [], idx: number[] = [];
    const resColor = (r: ResourceType) => new THREE.Color(RESOURCE_HEX[r]);
    for (const n of city.nodes) {
      for (const g of n.requires) {
        if (g.resource === 'road') continue;
        for (const p of g.anyOf) {
          const a = views.get(p), b = views.get(n.id);
          if (!a || !b) continue;
          const e: Edge = { from: p, to: n.id, resource: g.resource, index: this.edges.length };
          this.edges.push(e);
          this.byKey.set(`${p}>${n.id}`, e.index);
          let arr = this.inbound.get(n.id);
          if (!arr) this.inbound.set(n.id, (arr = []));
          arr.push(e.index);
          const A = new THREE.Vector3(a.group.position.x, a.height * 0.7, a.group.position.z);
          const B = new THREE.Vector3(b.group.position.x, b.height * 0.7, b.group.position.z);
          const dist = A.distanceTo(B);
          const C = A.clone().lerp(B, 0.5);
          C.y += Math.min(46, 7 + dist * 0.32);
          const curve = new THREE.QuadraticBezierCurve3(A, C, B);
          const pts = curve.getPoints(SEG);
          this.curvePts.push(pts);
          const c = resColor(g.resource);
          const base = pos.length / 3;
          for (let i = 0; i <= SEG; i++) {
            const p0 = pts[i]!, p1 = pts[Math.min(SEG, i + 1)]!, pm = pts[Math.max(0, i - 1)]!;
            const tan = p1.clone().sub(pm).normalize();
            const ref = Math.abs(tan.y) > 0.9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0);
            const n1 = new THREE.Vector3().crossVectors(tan, ref).normalize();
            const n2 = new THREE.Vector3().crossVectors(tan, n1).normalize();
            for (let k = 0; k <= RAD; k++) {
              const ang = (k / RAD) * Math.PI * 2;
              const r = 0.5;
              pos.push(p0.x + (n1.x * Math.cos(ang) + n2.x * Math.sin(ang)) * r, p0.y + (n1.y * Math.cos(ang) + n2.y * Math.sin(ang)) * r, p0.z + (n1.z * Math.cos(ang) + n2.z * Math.sin(ang)) * r);
              t.push(i / SEG);
              col.push(c.r, c.g, c.b);
            }
          }
          for (let i = 0; i < SEG; i++) {
            for (let k = 0; k < RAD; k++) {
              const a0 = base + i * (RAD + 1) + k, b0 = a0 + (RAD + 1);
              idx.push(a0, b0, a0 + 1, a0 + 1, b0, b0 + 1);
            }
          }
        }
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('aT', new THREE.Float32BufferAttribute(t, 1));
    geo.setAttribute('aCol', new THREE.Float32BufferAttribute(col, 3));
    const animArr = new Float32Array((pos.length / 3) * 3);
    for (let i = 0; i < animArr.length; i += 3) animArr[i] = -1;
    this.anim = new THREE.BufferAttribute(animArr, 3).setUsage(THREE.DynamicDrawUsage);
    this.pulseCol = new THREE.BufferAttribute(new Float32Array((pos.length / 3) * 3).fill(1), 3).setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('aAnim', this.anim);
    geo.setAttribute('aPulseCol', this.pulseCol);
    geo.setIndex(idx);
    this.dead = new Uint8Array(this.edges.length);
    this.material = new THREE.ShaderMaterial({
      uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib['fog']!, { uBase: { value: 0.26 }, uVisible: { value: 1 } }]),
      vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: false, fog: true, toneMapped: false,
    });
    this.mesh = new THREE.Mesh(geo, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 2;
    this.mesh.name = 'links';
    this.orbs = new THREE.InstancedMesh(
      new THREE.SphereGeometry(1, 10, 8),
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 1, depthWrite: false, toneMapped: false, fog: false }),
      48,
    );
    this.orbs.count = 0;
    this.orbs.frustumCulled = false;
    this.orbs.renderOrder = 9;
    this.orbs.name = 'pulse-orbs';
  }

  setVisible(v: boolean): void {
    this.material.uniforms['uVisible']!.value = v ? 1 : 0;
  }

  edgeIndex(from: NodeId, to: NodeId): number {
    return this.byKey.get(`${from}>${to}`) ?? -1;
  }
  inboundOf(to: NodeId): readonly number[] {
    return this.inbound.get(to) ?? [];
  }

  /** Persistent tint: edge from a non-functional provider is "dead". */
  setDead(edge: number, dead: boolean): void {
    const v = dead ? 1 : 0;
    if (this.dead[edge] === v) return;
    this.dead[edge] = v;
    const a = this.anim.array as Float32Array;
    for (let i = 0; i < VERTS_PER_EDGE; i++) a[(edge * VERTS_PER_EDGE + i) * 3 + 2] = v;
    this.dirty = true;
  }
  isDead(edge: number): boolean {
    return this.dead[edge] === 1;
  }

  pulse(edge: number, now: number, dur: number, color: THREE.Color): void {
    if (edge < 0) return;
    const pc = this.pulseCol.array as Float32Array;
    for (let i = 0; i < VERTS_PER_EDGE; i++) {
      const o = (edge * VERTS_PER_EDGE + i) * 3;
      pc[o] = color.r; pc[o + 1] = color.g; pc[o + 2] = color.b;
    }
    this.pulseCol.needsUpdate = true;
    this.pulses.push({ edge, start: now, dur, color });
  }

  clearPulses(): void {
    const a = this.anim.array as Float32Array;
    for (const p of this.pulses) for (let i = 0; i < VERTS_PER_EDGE; i++) a[(p.edge * VERTS_PER_EDGE + i) * 3] = -1;
    this.pulses.length = 0;
    this.dirty = true;
  }

  update(now: number, cam?: THREE.Vector3): void {
    const a = this.anim.array as Float32Array;
    let orbN = 0;
    for (let k = this.pulses.length - 1; k >= 0; k--) {
      const p = this.pulses[k]!;
      const tt = (now - p.start) / p.dur;
      const done = tt > 1.15;
      const head = tt < 0 ? -1 : done ? -1 : tt;
      const glow = tt < 0 || done ? 0 : Math.max(0, 1 - Math.abs(tt - 0.5) * 1.6);
      const base = p.edge * VERTS_PER_EDGE;
      for (let i = 0; i < VERTS_PER_EDGE; i++) {
        a[(base + i) * 3] = head;
        a[(base + i) * 3 + 1] = glow;
      }
      this.dirty = true;
      if (!done && tt >= 0 && orbN < 48) {
        const pts = this.curvePts[p.edge]!;
        const f = Math.min(1, Math.max(0, tt)) * (pts.length - 1);
        const i0 = Math.min(pts.length - 2, Math.floor(f)), fr = f - i0;
        const A = pts[i0]!, B = pts[i0 + 1]!;
        this.vp.set(A.x + (B.x - A.x) * fr, A.y + (B.y - A.y) * fr, A.z + (B.z - A.z) * fr);
        const dist = cam ? cam.distanceTo(this.vp) : 300;
        const sc = Math.min(1.35, Math.max(0.45, dist * 0.0032)) * (0.85 + 0.2 * Math.sin(tt * 12));
        this.vs.set(sc, sc, sc);
        this.orbs.setMatrixAt(orbN, this.mtx.compose(this.vp, this.quat, this.vs));
        this.orbs.setColorAt(orbN, p.color);
        orbN++;
      }
      if (done) this.pulses.splice(k, 1);
    }
    this.orbs.count = orbN;
    this.orbs.instanceMatrix.needsUpdate = true;
    if (this.orbs.instanceColor) this.orbs.instanceColor.needsUpdate = true;
    if (this.dirty) {
      this.anim.needsUpdate = true;
      this.dirty = false;
    }
  }

  get activePulses(): number {
    return this.pulses.length;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.material.dispose();
    this.orbs.geometry.dispose();
    (this.orbs.material as THREE.Material).dispose();
  }
}
