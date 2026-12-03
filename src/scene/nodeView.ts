/** NodeView: one per city node. Holds the model group, status ring (gauge), marker and animated visual state. */
import * as THREE from 'three';
import type { CityNode, NodeVisualState } from '../contracts';
import { glowMaterial } from './materials';
import { STATE_HEX, HEX } from './palette';
import { nodeHeight, nodeRadius, nodeScale } from './layout';

export interface NodeVisual {
  readonly state: NodeVisualState;
  /** 0..1 or null */
  readonly backup: number | null;
  /** 0..1 or null */
  readonly repair: number | null;
}
export const OPERATIONAL: NodeVisual = { state: 'operational', backup: null, repair: null };

const RING_VERT = /* glsl */ `
varying vec2 vP;
void main(){ vP = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const RING_FRAG = /* glsl */ `
varying vec2 vP;
uniform vec3 uColor; uniform float uFill, uOpacity, uTime, uPulse, uSweep, uInner, uOuter, uHi;
void main(){
  float ang = atan(vP.x, vP.y); if (ang < 0.0) ang += 6.2831853;
  float a01 = ang / 6.2831853;
  float r = (length(vP) - uInner) / (uOuter - uInner);
  float edge = smoothstep(0.0, 0.3, r) * smoothstep(1.0, 0.7, r);
  float filled = 1.0 - step(uFill, a01);
  float pulse = 1.0 + uPulse * 0.45 * sin(uTime * 7.0);
  vec3 col = mix(uColor * 0.55, uColor, filled);
  float alpha = uOpacity * edge * mix(0.28, 1.0, filled) * pulse;
  float d = fract(a01 - uTime * 0.6);
  float w = smoothstep(0.22, 0.0, d) * uSweep;
  col += vec3(0.5) * w; alpha = clamp(alpha + w * edge * 0.9, 0.0, 1.0);
  col = mix(col, vec3(1.0, 0.97, 0.85), uHi * 0.45);
  alpha = clamp(alpha + uHi * 0.35 * edge, 0.0, 1.0);
  gl_FragColor = vec4(col, alpha);
}`;

const BEAM_VERT = /* glsl */ `
varying float vH; varying vec2 vUv;
void main(){ vH = position.y; vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const BEAM_FRAG = /* glsl */ `
varying float vH; varying vec2 vUv;
uniform vec3 uColor; uniform float uOpacity, uTime, uHeight;
void main(){
  float t = clamp(vH / uHeight, 0.0, 1.0);
  float a = (1.0 - t) * (1.0 - t) * uOpacity * (0.75 + 0.25 * sin(uTime * 4.0 + vUv.x * 12.0));
  gl_FragColor = vec4(uColor, a);
}`;

export class NodeView {
  readonly id: string;
  readonly node: CityNode;
  readonly group = new THREE.Group();
  /** Scaled container for the kind-specific model. */
  readonly body = new THREE.Group();
  readonly pick: THREE.Mesh;
  readonly radius: number;
  readonly height: number;
  readonly scale: number;

  /** What the data says (set by applyFrame / setNodeVisualState). */
  target: NodeVisual = OPERATIONAL;
  /** What is currently displayed (lags target during cascade stagger). */
  shown: NodeVisual = OPERATIONAL;
  private pending: { at: number; v: NodeVisual } | null = null;

  /** Window-light uniforms driven by functional state (districts, hospital...). */
  readonly litUniforms: { value: number }[] = [];
  litValue = 1;
  /** Street-lamp material (districts). */
  lampMaterial: THREE.MeshBasicMaterial | null = null;
  /** State-coloured emissive accent for beacons/LEDs. */
  readonly accent = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: HEX.turquoise, emissiveIntensity: 1.6, roughness: 0.4 });
  /** Signal lamps etc.: dark when not functional, state coloured when functional. */
  readonly lamp = new THREE.MeshStandardMaterial({ color: 0x223322, emissive: HEX.turquoise, emissiveIntensity: 1.6, roughness: 0.4 });

  private readonly ringMat: THREE.ShaderMaterial;
  private readonly ring: THREE.Mesh;
  private readonly markerMat: THREE.MeshBasicMaterial;
  private readonly marker: THREE.Mesh;
  private readonly haloMat: THREE.MeshBasicMaterial;
  private readonly halo: THREE.Mesh;
  private readonly beamMat: THREE.ShaderMaterial;
  private readonly beam: THREE.Mesh;
  private fill = 1;
  private beamK = 0;
  private hi = 0;
  private hiTarget = 0;
  private hover = 0;
  private hoverTarget = 0;
  private readonly col = new THREE.Color(HEX.turquoise);
  private opacity = 0.35;
  private readonly markerBase: number;

  constructor(node: CityNode) {
    this.id = node.id;
    this.node = node;
    this.scale = nodeScale(node);
    this.radius = nodeRadius(node);
    this.height = nodeHeight(node);
    this.group.name = `node:${node.id}`;
    this.group.userData['nodeId'] = node.id;
    this.group.position.set(node.position.x, 0, node.position.z);
    this.body.scale.setScalar(this.scale);
    this.group.add(this.body);

    // pick proxy (never rendered)
    const pr = Math.max(this.radius * 0.95, 3.5);
    this.pick = new THREE.Mesh(new THREE.CylinderGeometry(pr, pr, this.height + 4, 12, 1), new THREE.MeshBasicMaterial({ visible: false }));
    this.pick.position.y = (this.height + 4) / 2;
    this.pick.visible = false;
    this.pick.userData['pickNodeId'] = node.id;
    this.group.add(this.pick);

    // ground ring / gauge
    const ringR = node.kind === 'district' ? 7.8 : this.radius; // district cores: the ring hugs the market square
    const outer = ringR * 1.2, inner = outer - Math.max(0.9, ringR * 0.1);
    this.ringMat = glowMaterial(RING_VERT, RING_FRAG, {
      uColor: { value: new THREE.Color(HEX.turquoise) }, uFill: { value: 1 }, uOpacity: { value: 0.35 }, uTime: { value: 0 },
      uPulse: { value: 0 }, uSweep: { value: 0 }, uInner: { value: inner }, uOuter: { value: outer }, uHi: { value: 0 },
    });
    this.ring = new THREE.Mesh(new THREE.RingGeometry(inner, outer, 64, 1), this.ringMat);
    this.ring.rotation.x = -Math.PI / 2;
    this.ring.position.y = 0.22;
    this.ring.renderOrder = 3;
    this.group.add(this.ring);

    // floating marker (diamond) + halo
    this.markerBase = this.height + Math.max(3, this.radius * 0.35);
    const ms = Math.max(1.2, this.radius * 0.16);
    this.markerMat = new THREE.MeshBasicMaterial({ color: HEX.coral, toneMapped: false });
    this.marker = new THREE.Mesh(new THREE.OctahedronGeometry(ms, 0), this.markerMat);
    this.marker.scale.set(0.8, 1.35, 0.8);
    this.marker.position.y = this.markerBase;
    this.marker.visible = false;
    this.group.add(this.marker);
    this.haloMat = new THREE.MeshBasicMaterial({ color: HEX.coral, transparent: true, opacity: 0.14, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, fog: false });
    this.halo = new THREE.Mesh(new THREE.SphereGeometry(ms * 2.1, 16, 12), this.haloMat);
    this.halo.position.y = this.markerBase;
    this.halo.visible = false;
    this.group.add(this.halo);

    // highlight beam (agent refs / hover)
    const bh = this.height + 26;
    this.beamMat = glowMaterial(BEAM_VERT, BEAM_FRAG, { uColor: { value: new THREE.Color(HEX.cyan) }, uOpacity: { value: 0 }, uTime: { value: 0 }, uHeight: { value: bh } }, { additive: true, side: THREE.DoubleSide });
    this.beam = new THREE.Mesh(new THREE.CylinderGeometry(this.radius * 0.28, this.radius * 0.5, bh, 24, 1, true), this.beamMat);
    this.beam.position.y = bh / 2;
    this.beam.visible = false;
    this.beam.renderOrder = 4;
    this.group.add(this.beam);

    this.applyShown(OPERATIONAL, true);
  }

  get isFailed(): boolean {
    return this.shown.state === 'failed' || this.shown.state === 'repairing';
  }

  setTarget(v: NodeVisual, delaySec: number, now: number): void {
    const t = this.target;
    if (t.state === v.state && t.backup === v.backup && t.repair === v.repair) return;
    this.target = v;
    if (delaySec > 0 && !isRecovery(this.shown.state, v.state)) this.pending = { at: now + delaySec, v };
    else {
      this.pending = null;
      this.applyShown(v, false);
    }
  }
  /** Skip all animation and show the target now. */
  snap(): void {
    this.pending = null;
    this.applyShown(this.target, true);
  }

  setHighlight(on: boolean): void {
    this.hiTarget = on ? 1 : 0;
  }
  setHover(on: boolean): void {
    this.hoverTarget = on ? 1 : 0;
  }

  private applyShown(v: NodeVisual, instant: boolean): void {
    this.shown = v;
    const st = v.state;
    this.col.setHex(STATE_HEX[st]);
    const u = this.ringMat.uniforms;
    let fill = 1, op = 0.38, pulse = 0, sweep = 0;
    switch (st) {
      case 'operational': op = 0.42; break;
      case 'on_backup': fill = Math.max(0.04, v.backup ?? 1); op = 1; break;
      case 'backup_low': fill = Math.max(0.04, v.backup ?? 0.2); op = 1; pulse = 1; break;
      case 'down_dependency': op = 0.85; break;
      case 'failed': op = 1; pulse = 1; break;
      case 'repairing': fill = Math.max(0.05, v.repair ?? 0.1); op = 1; sweep = 1; break;
    }
    (u['uPulse'] as THREE.IUniform<number>).value = pulse;
    (u['uSweep'] as THREE.IUniform<number>).value = sweep;
    this.opacity = op;
    if (instant) {
      this.fill = fill;
      (u['uFill'] as THREE.IUniform<number>).value = fill;
      (u['uOpacity'] as THREE.IUniform<number>).value = op;
      (u['uColor'] as THREE.IUniform<THREE.Color>).value.copy(this.col);
      this.litValue = litFor(st);
      for (const l of this.litUniforms) l.value = this.litValue;
    }
    this.fillTarget = fill;
    const showMarker = st !== 'operational';
    this.marker.visible = showMarker;
    this.halo.visible = showMarker;
    this.markerMat.color.setHex(STATE_HEX[st]);
    this.haloMat.color.setHex(STATE_HEX[st]);
    this.accent.emissive.setHex(STATE_HEX[st]);
    this.accent.emissiveIntensity = st === 'operational' ? 1.0 : 2.0;
    const functional = st === 'operational' || st === 'on_backup' || st === 'backup_low';
    this.lamp.emissive.setHex(st === 'on_backup' || st === 'backup_low' ? HEX.gold : HEX.turquoise);
    this.lamp.emissiveIntensity = functional ? 1.8 : 0.0;
  }
  private fillTarget = 1;

  update(dt: number, time: number, now: number, camDist = 300): void {
    if (this.pending && now >= this.pending.at) {
      const v = this.pending.v;
      this.pending = null;
      this.applyShown(v, false);
    }
    const u = this.ringMat.uniforms;
    const k = 1 - Math.exp(-dt * 7);
    (u['uTime'] as THREE.IUniform<number>).value = time;
    this.beamMat.uniforms['uTime']!.value = time;
    // ease colour/fill/opacity
    const uc = (u['uColor'] as THREE.IUniform<THREE.Color>).value;
    uc.lerp(this.col, k);
    this.fill += (this.fillTarget - this.fill) * k;
    (u['uFill'] as THREE.IUniform<number>).value = this.fill;
    const uo = u['uOpacity'] as THREE.IUniform<number>;
    uo.value += (this.opacity - uo.value) * k;
    // hover / highlight
    this.hi += (this.hiTarget - this.hi) * k;
    this.hover += (this.hoverTarget - this.hover) * k;
    (u['uHi'] as THREE.IUniform<number>).value = Math.max(this.hi * 0.9, this.hover * 0.6);
    const st = this.shown.state;
    const stateBeam = st === 'failed' || st === 'repairing' ? 0.55 : st === 'down_dependency' ? 0.26 : st === 'backup_low' ? 0.3 + 0.12 * Math.sin(time * 8) : st === 'on_backup' ? 0.16 : 0;
    this.beamK += (stateBeam - this.beamK) * k;
    const bo = Math.max(this.hi * 0.45, this.hover * 0.22, this.beamK);
    const bc = this.beamMat.uniforms['uColor']!.value as THREE.Color;
    if (this.hi > 0.3) bc.setHex(HEX.cyan);
    else bc.copy(this.col);
    this.beamMat.uniforms['uOpacity']!.value = bo;
    this.beam.visible = bo > 0.01;
    // lights
    const lt = litFor(this.shown.state) * (this.shown.state === 'backup_low' ? 0.7 + 0.3 * Math.sin(time * 9) : 1);
    this.litValue += (lt - this.litValue) * (1 - Math.exp(-dt * 2.6));
    for (const l of this.litUniforms) l.value = this.litValue;
    if (this.lampMaterial) this.lampMaterial.color.setRGB(0.05 + this.litValue * 1.0, 0.04 + this.litValue * 0.78, 0.03 + this.litValue * 0.34);
    if (this.shown.state === 'backup_low') this.lamp.emissiveIntensity = 0.9 + 0.9 * Math.sin(time * 9);
    if (this.marker.visible) {
      const ms = Math.min(2.1, Math.max(0.8, camDist * 0.0052));
      this.marker.scale.set(0.8 * ms, 1.35 * ms, 0.8 * ms);
      this.marker.position.y = this.markerBase + ms * 1.2 + Math.sin(time * 2.2 + this.radius) * 0.7;
      this.marker.rotation.y = time * 1.4;
      this.halo.position.y = this.marker.position.y;
      this.halo.scale.setScalar(ms * 0.62 * (1 + 0.14 * Math.sin(time * 5)));
    }
  }

  dispose(): void {
    this.group.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) {
        m.geometry.dispose();
      }
    });
    this.ringMat.dispose();
    this.markerMat.dispose();
    this.haloMat.dispose();
    this.beamMat.dispose();
    this.accent.dispose();
    this.lamp.dispose();
  }
}

function isRecovery(from: NodeVisualState, to: NodeVisualState): boolean {
  const rank = (s: NodeVisualState) => (s === 'operational' ? 0 : s === 'on_backup' ? 1 : s === 'backup_low' ? 2 : s === 'repairing' ? 3 : s === 'down_dependency' ? 4 : 5);
  return rank(to) < rank(from);
}

function litFor(s: NodeVisualState): number {
  switch (s) {
    case 'operational': return 1;
    case 'on_backup': return 0.82;
    case 'backup_low': return 0.55;
    default: return 0;
  }
}

