/** Cosmetic effects: shockwave rings, smoke + spark particles, camera shake. Fixed-size pools, no per-frame allocation. */
import * as THREE from 'three';

const P_VERT = /* glsl */ `
attribute float aSize; attribute float aAlpha; attribute vec3 aColor;
uniform float uPx;
varying float vA; varying vec3 vC;
void main(){
  vA = aAlpha; vC = aColor;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = clamp(aSize * uPx / max(1.0, -mv.z), 0.0, 220.0);
}`;
const P_FRAG = /* glsl */ `
varying float vA; varying vec3 vC;
void main(){
  float d = length(gl_PointCoord - 0.5);
  float a = smoothstep(0.5, 0.05, d) * vA;
  if (a < 0.01) discard;
  gl_FragColor = vec4(vC, a);
  #include <colorspace_fragment>
}`;

class ParticleSystem {
  readonly points: THREE.Points;
  private readonly n: number;
  private readonly pos: Float32Array;
  private readonly vel: Float32Array;
  private readonly col: Float32Array;
  private readonly size: Float32Array;
  private readonly alpha: Float32Array;
  private readonly life: Float32Array;
  private readonly age: Float32Array;
  private readonly grow: Float32Array;
  private readonly size0: Float32Array;
  private readonly a0: Float32Array;
  private readonly drag: Float32Array;
  private head = 0;
  private readonly attrs: THREE.BufferAttribute[] = [];
  readonly uniforms = { uPx: { value: 800 } };

  constructor(capacity: number, additive: boolean) {
    this.n = capacity;
    this.pos = new Float32Array(capacity * 3);
    this.vel = new Float32Array(capacity * 3);
    this.col = new Float32Array(capacity * 3);
    this.size = new Float32Array(capacity);
    this.alpha = new Float32Array(capacity);
    this.life = new Float32Array(capacity).fill(1);
    this.age = new Float32Array(capacity).fill(1);
    this.grow = new Float32Array(capacity);
    this.size0 = new Float32Array(capacity);
    this.a0 = new Float32Array(capacity);
    this.drag = new Float32Array(capacity);
    const g = new THREE.BufferGeometry();
    const mk = (arr: Float32Array, item: number, name: string) => {
      const a = new THREE.BufferAttribute(arr, item).setUsage(THREE.DynamicDrawUsage);
      g.setAttribute(name, a);
      this.attrs.push(a);
    };
    mk(this.pos, 3, 'position');
    mk(this.size, 1, 'aSize');
    mk(this.alpha, 1, 'aAlpha');
    mk(this.col, 3, 'aColor');
    const mat = new THREE.ShaderMaterial({
      uniforms: this.uniforms, vertexShader: P_VERT, fragmentShader: P_FRAG, transparent: true, depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending, toneMapped: false, fog: false,
    });
    this.points = new THREE.Points(g, mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 5;
  }

  spawn(x: number, y: number, z: number, vx: number, vy: number, vz: number, size: number, grow: number, life: number, a: number, r: number, g: number, b: number, drag = 0.6): void {
    const i = this.head;
    this.head = (this.head + 1) % this.n;
    const k = i * 3;
    this.pos[k] = x; this.pos[k + 1] = y; this.pos[k + 2] = z;
    this.vel[k] = vx; this.vel[k + 1] = vy; this.vel[k + 2] = vz;
    this.col[k] = r; this.col[k + 1] = g; this.col[k + 2] = b;
    this.size0[i] = size; this.grow[i] = grow; this.life[i] = life; this.age[i] = 0; this.a0[i] = a; this.drag[i] = drag;
    this.size[i] = size; this.alpha[i] = a;
  }

  update(dt: number): void {
    for (let i = 0; i < this.n; i++) {
      if (this.age[i]! >= this.life[i]!) {
        this.alpha[i] = 0;
        continue;
      }
      this.age[i] = this.age[i]! + dt;
      const t = Math.min(1, this.age[i]! / this.life[i]!);
      const k = i * 3;
      const d = Math.exp(-this.drag[i]! * dt);
      this.vel[k] = this.vel[k]! * d; this.vel[k + 1] = this.vel[k + 1]! * d; this.vel[k + 2] = this.vel[k + 2]! * d;
      this.pos[k] = this.pos[k]! + this.vel[k]! * dt;
      this.pos[k + 1] = this.pos[k + 1]! + this.vel[k + 1]! * dt;
      this.pos[k + 2] = this.pos[k + 2]! + this.vel[k + 2]! * dt;
      this.size[i] = this.size0[i]! * (1 + this.grow[i]! * t);
      this.alpha[i] = this.a0[i]! * (1 - t) * Math.min(1, t * 8);
    }
    for (const a of this.attrs) a.needsUpdate = true;
  }
  dispose(): void {
    this.points.geometry.dispose();
    (this.points.material as THREE.Material).dispose();
  }
}

interface Ring {
  readonly mesh: THREE.Mesh;
  readonly mat: THREE.MeshBasicMaterial;
  start: number;
  dur: number;
  r0: number;
  r1: number;
  active: boolean;
}

interface Pending {
  at: number;
  kind: 'shock' | 'burst' | 'sparkle';
  x: number;
  z: number;
  y: number;
  r: number;
  color: number;
}

export class Fx {
  readonly group = new THREE.Group();
  private readonly smoke: ParticleSystem;
  private readonly glow: ParticleSystem;
  private readonly rings: Ring[] = [];
  private readonly pending: Pending[] = [];
  private shakeAmp = 0;
  private shakeStart = 0;
  private readonly emitters = new Map<string, { x: number; y: number; z: number; acc: number; r: number }>();
  reduced = false;
  private readonly c = new THREE.Color();

  constructor(smokeCap: number) {
    this.group.name = 'fx';
    this.smoke = new ParticleSystem(smokeCap, false);
    this.glow = new ParticleSystem(Math.max(200, smokeCap >> 1), true);
    this.group.add(this.smoke.points, this.glow.points);
    const geo = new THREE.RingGeometry(0.9, 1, 72, 1);
    geo.rotateX(-Math.PI / 2);
    for (let i = 0; i < 10; i++) {
      const mat = new THREE.MeshBasicMaterial({ color: 0xff5e62, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, fog: false, side: THREE.DoubleSide });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.visible = false;
      mesh.renderOrder = 6;
      mesh.position.y = 0.5;
      this.group.add(mesh);
      this.rings.push({ mesh, mat, start: 0, dur: 1, r0: 1, r1: 10, active: false });
    }
  }

  setPixelScale(px: number): void {
    this.smoke.uniforms.uPx.value = px;
    this.glow.uniforms.uPx.value = px;
  }

  setEmitter(id: string, on: boolean, x: number, y: number, z: number, r: number): void {
    if (on) {
      if (!this.emitters.has(id)) this.emitters.set(id, { x, y, z, acc: Math.abs(x * 7 + z) % 1, r });
    } else this.emitters.delete(id);
  }

  schedule(at: number, kind: Pending['kind'], x: number, z: number, y: number, r: number, color: number): void {
    this.pending.push({ at, kind, x, y, z, r, color });
  }

  shockwave(now: number, x: number, z: number, r: number, color: number, dur = 1.5): void {
    const ring = this.rings.find((q) => !q.active) ?? this.rings[0]!;
    ring.active = true;
    ring.start = now;
    ring.dur = dur;
    ring.r0 = 1;
    ring.r1 = r;
    ring.mat.color.setHex(color);
    ring.mesh.position.x = x;
    ring.mesh.position.z = z;
    ring.mesh.visible = true;
    this.shake(now, r > 20 ? 0.9 : 0.4);
  }

  burst(x: number, y: number, z: number, hex: number, count: number, speed: number): void {
    this.c.setHex(hex);
    const n = this.reduced ? Math.ceil(count / 3) : count;
    for (let i = 0; i < n; i++) {
      const a = (i * 2.399) % (Math.PI * 2);
      const e = 0.4 + ((i * 0.618) % 1) * 0.9;
      const s = speed * (0.5 + ((i * 0.37) % 1));
      this.glow.spawn(x, y, z, Math.cos(a) * s * 0.5, s * e, Math.sin(a) * s * 0.5, 2.4, -0.4, 1.0 + ((i * 0.13) % 0.8), 0.95, this.c.r, this.c.g, this.c.b, 1.2);
    }
  }

  clearPending(): void {
    this.pending.length = 0;
    for (const r of this.rings) {
      r.active = false;
      r.mesh.visible = false;
    }
  }

  shake(now: number, amp: number): void {
    if (this.reduced) return;
    this.shakeAmp = Math.max(this.shakeAmp, amp);
    this.shakeStart = now;
  }
  /** Camera offset (x,y) for the current time; call once per frame. */
  shakeOffset(now: number, out: { x: number; y: number }): void {
    const t = now - this.shakeStart;
    const amp = this.shakeAmp * Math.exp(-t * 4.5);
    if (amp < 0.01) {
      out.x = 0;
      out.y = 0;
      this.shakeAmp = 0;
      return;
    }
    out.x = Math.sin(now * 53) * amp;
    out.y = Math.cos(now * 47) * amp * 0.7;
  }

  update(dt: number, now: number): void {
    for (let i = this.pending.length - 1; i >= 0; i--) {
      const p = this.pending[i]!;
      if (now < p.at) continue;
      this.pending.splice(i, 1);
      if (p.kind === 'shock') this.shockwave(now, p.x, p.z, p.r, p.color, p.r > 20 ? 1.6 : 1.1);
      else if (p.kind === 'burst') this.burst(p.x, p.y, p.z, p.color, 26, p.r);
      else {
        this.burst(p.x, p.y, p.z, p.color, 34, p.r);
        this.shockwave(now, p.x, p.z, p.r * 1.6, p.color, 1.0);
      }
    }
    for (const r of this.rings) {
      if (!r.active) continue;
      const t = (now - r.start) / r.dur;
      if (t >= 1) {
        r.active = false;
        r.mesh.visible = false;
        continue;
      }
      const e = 1 - Math.pow(1 - t, 3);
      const rad = r.r0 + (r.r1 - r.r0) * e;
      r.mesh.scale.set(rad, 1, rad);
      r.mat.opacity = (1 - t) * 0.9;
    }
    // smoke from failed nodes (warm grey, rising)
    if (!this.reduced || this.emitters.size < 6) {
      for (const e of this.emitters.values()) {
        e.acc += dt * 5;
        while (e.acc >= 1) {
          e.acc -= 1;
          const jx = ((now * 13.7 + e.x) % 1) - 0.5, jz = ((now * 9.1 + e.z) % 1) - 0.5;
          this.smoke.spawn(e.x + jx * e.r * 0.4, e.y, e.z + jz * e.r * 0.4, 0.5 + jx, 3.2 + Math.abs(jz) * 2, jz, 3.6, 3.2, 3.8, 0.5, 0.78, 0.7, 0.62, 0.35);
        }
      }
    }
    this.smoke.update(dt);
    this.glow.update(dt);
  }

  get smokeCount(): number {
    return this.emitters.size;
  }

  dispose(): void {
    this.smoke.dispose();
    this.glow.dispose();
    for (const r of this.rings) r.mat.dispose();
    this.rings[0]?.mesh.geometry.dispose();
  }
}
