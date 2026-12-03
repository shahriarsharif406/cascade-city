/**
 * SceneGraph: Node-safe assembly of the whole 3D scene (no WebGLRenderer, no DOM needed).
 * The WebGL layer (index.ts) renders `root`; tests (P18-P20) build and drive it directly.
 */
import * as THREE from 'three';
import {
  CASCADE_STAGGER_MS, KIND_META, visualStateOf,
  type CityGraph, type LightingPreset, type NodeId, type NodeVisualDetail, type NodeVisualState, type PlanPreview, type SimEvent, type TickFrame, type Vec2,
} from '../contracts';
import { CrewLayer } from './crews';
import { buildDepot } from './depot';
import { Fabric } from './fabric';
import { Fx } from './fx';
import { KIND_BUILDERS } from './kinds';
import type { KindCtx, Mats } from './kinds/util';
import { createTerrainField, nodeRadius, scatterTrees, type TerrainField, type TreeInst } from './layout';
import { Links } from './links';
import { createSharedMaterials, makeBuildingMaterial } from './materials';
import { NodeView, type NodeVisual } from './nodeView';
import { HEX } from './palette';
import { QUALITY, type Quality, type QualityCfg } from './quality';
import { Routes } from './routes';
import { createSky, type SkyRig } from './sky';
import { buildTerrain, type TerrainResult } from './terrain';
import { Traffic } from './traffic';
import { buildTrees } from './vegetation';
import { setModelDetail } from './geom';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export interface GraphOptions {
  readonly quality: Quality;
  readonly reducedMotion: boolean;
  readonly lighting: LightingPreset;
}

const FUNCTIONAL: ReadonlySet<NodeVisualState> = new Set<NodeVisualState>(['operational', 'on_backup', 'backup_low']);
const PULSE_SEC = 0.62;

export class SceneGraph {
  readonly root = new THREE.Scene();
  readonly views = new Map<NodeId, NodeView>();
  readonly field: TerrainField;
  readonly sky: SkyRig;
  readonly fx: Fx;
  readonly links: Links;
  readonly crews: CrewLayer;
  readonly routes: Routes;
  readonly terrain: TerrainResult;
  readonly fabric: Fabric;
  readonly traffic: Traffic;
  readonly trees: TreeInst[];
  readonly mats: Mats;
  readonly cfg: QualityCfg;
  time = 0;
  now = 0;
  reduced: boolean;
  private minFailedRank = 0;
  private readonly pickables: THREE.Object3D[] = [];
  private readonly disposers: (() => void)[] = [];
  private lighting: LightingPreset;
  private lastPlayedTick = -1;

  constructor(readonly city: CityGraph, opts: GraphOptions) {
    this.cfg = QUALITY[opts.quality];
    this.reduced = opts.reducedMotion;
    this.lighting = opts.lighting;
    this.mats = createSharedMaterials();
    const bmats: THREE.Material[] = [];
    const newBuildingMat = (base = 0xffffff) => {
      const bm = makeBuildingMaterial(base);
      bmats.push(bm.material);
      return bm;
    };
    this.field = createTerrainField(city);
    this.sky = createSky(opts.lighting, city.extent);
    this.root.add(this.sky.dome, this.sky.sun, this.sky.sun.target, this.sky.hemi);
    this.root.fog = this.sky.fog;

    this.fabric = new Fabric(city, this.field, this.cfg);
    this.root.add(this.fabric.group);
    this.disposers.push(() => this.fabric.dispose());
    const built = this.fabric.plan.built;
    this.terrain = buildTerrain(city, this.field, this.cfg.groundSegments, built);
    this.root.add(this.terrain.group);
    this.syncWater();

    this.trees = [
      ...scatterTrees(city, this.field, { density: this.cfg.treeDensity, max: this.cfg.treeMax, exclusion: built }),
      ...this.fabric.plan.trees,
    ];
    const trees = buildTrees(this.trees, this.cfg.shadows, this.cfg.treeDetail);
    this.root.add(trees.group);
    this.disposers.push(() => trees.dispose());

    // node model tessellation follows the quality tier (restored to full detail afterwards for other callers)
    setModelDetail(opts.quality === 'high' ? 1 : opts.quality === 'medium' ? 0.6 : 0.42, opts.quality === 'high' ? 2 : 1);
    const nodesGroup = new THREE.Group();
    nodesGroup.name = 'nodes';
    const ctxBase = { mats: this.mats, citySeed: city.seed, newBuildingMat };
    for (const node of city.nodes) {
      const view = new NodeView(node);
      // site pad under every non-district node
      if (node.kind !== 'district') {
        const r = Math.max(view.radius * 1.02, 4);
        const pad = new THREE.Mesh(new THREE.CylinderGeometry(r, r * 1.06, 3.2, opts.quality === 'high' ? 40 : 24), this.mats.pad);
        pad.position.y = -1.6 + 0.2;
        pad.receiveShadow = true;
        pad.name = 'pad';
        view.group.add(pad);
      }
      const ctx: KindCtx = { ...ctxBase, view };
      KIND_BUILDERS[node.kind](ctx);
      view.body.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.isMesh && m.name === 'steam') m.castShadow = false;
      });
      this.views.set(node.id, view);
      this.pickables.push(view.pick);
      nodesGroup.add(view.group);
    }
    setModelDetail(1, 2);
    this.root.add(nodesGroup);
    const merged = mergeStaticNodeMeshes(this.views.values(), new Set<THREE.Material>(Object.values(this.mats).filter((m) => m !== this.mats.steam)));
    merged.name = 'nodes-static';
    this.root.add(merged);
    this.disposers.push(() => merged.traverse((o) => { if ((o as THREE.Mesh).isMesh) (o as THREE.Mesh).geometry.dispose(); }));
    this.disposers.push(() => {
      for (const v of this.views.values()) v.dispose();
      for (const m of bmats) m.dispose();
    });

    this.root.add(buildDepot(city.depot, this.mats));
    this.links = new Links(city, this.views);
    this.root.add(this.links.mesh, this.links.orbs);
    this.fx = new Fx(this.cfg.smoke);
    this.fx.reduced = this.reduced;
    this.root.add(this.fx.group);
    const posOf = (id: string): Vec2 | null => this.views.get(id)?.node.position ?? null;
    this.crews = new CrewLayer(this.mats, city.depot, (id) => this.views.get(id)?.radius ?? 6, posOf, this.fx);
    this.crews.reduced = this.reduced;
    this.root.add(this.crews.group);
    this.routes = new Routes(city.depot, posOf, (id) => this.views.get(id)?.height ?? 8);
    this.root.add(this.routes.group);
    this.traffic = new Traffic([...this.terrain.roads, ...this.fabric.plan.trafficRoutes], this.cfg.cars, this.mats, city.seed);
    this.root.add(this.traffic.mesh);
    this.disposers.push(
      () => this.terrain.dispose(), () => this.links.dispose(), () => this.fx.dispose(), () => this.crews.dispose(),
      () => this.routes.dispose(), () => this.traffic.dispose(), () => this.sky.dispose(),
    );
    this.root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh && m.geometry && m.name !== 'ground') m.castShadow = m.castShadow && this.cfg.shadows;
    });
  }

  get pickTargets(): readonly THREE.Object3D[] {
    return this.pickables;
  }

  private syncWater(): void {
    const u = this.terrain.waterUniforms;
    if (!u['uSunDir']) return;
    const spec = this.sky.spec();
    (u['uSunDir']!.value as THREE.Vector3).copy(this.sky.sunDir);
    (u['uSunCol']!.value as THREE.Color).setHex(spec.sunColor);
    (u['uSkyTop']!.value as THREE.Color).setHex(spec.top);
    (u['uSkyHor']!.value as THREE.Color).setHex(spec.horizon);
  }

  setLighting(p: LightingPreset): void {
    this.lighting = p;
    this.sky.setPreset(p);
    this.syncWater();
  }
  get lightingPreset(): LightingPreset {
    return this.lighting;
  }

  setReduced(r: boolean): void {
    this.reduced = r;
    this.fx.reduced = r;
    this.crews.reduced = r;
  }

  // ---------- state ----------
  /** Per-node TARGET visual state (what the data says). Used by tests and the UI legend. */
  getVisualStates(): Record<NodeId, NodeVisual> {
    const out: Record<NodeId, NodeVisual> = {};
    for (const [id, v] of this.views) out[id] = v.target;
    return out;
  }

  setNodeVisualState(id: NodeId, state: NodeVisualState, detail?: NodeVisualDetail, delay = 0): void {
    const v = this.views.get(id);
    if (!v) return;
    v.setTarget({ state, backup: detail?.backupFraction ?? null, repair: detail?.repairProgress ?? null }, delay, this.now);
  }

  /** `stagger` = live playback: degrading changes ripple outward by cascade depth. */
  applyFrame(frame: TickFrame, stagger: boolean): void {
    // minimum rank among failed nodes drives hop depth for backup transitions
    let minRank = 99;
    for (const v of this.views.values()) {
      const nf = frame.nodes[v.id];
      if (nf && nf.status === 'failed') minRank = Math.min(minRank, KIND_META[v.node.kind].rank);
    }
    this.minFailedRank = minRank === 99 ? 0 : minRank;
    const animate = stagger && !this.reduced;
    for (const v of this.views.values()) {
      const nf = frame.nodes[v.id];
      if (!nf) continue;
      const st = visualStateOf(nf);
      const next: NodeVisual = { state: st, backup: nf.backupFraction, repair: nf.repairProgress };
      let delay = 0;
      if (animate) {
        const depth = nf.cascadeDepth ?? Math.max(0, KIND_META[v.node.kind].rank - this.minFailedRank);
        delay = depth * (CASCADE_STAGGER_MS / 1000) + (depth > 0 ? PULSE_SEC * 0.85 : 0);
      }
      v.setTarget(next, delay, this.now);
      if (!animate) v.snap();
    }
    this.crews.apply(frame.crews, !animate);
    if (!animate) {
      this.links.clearPulses();
      this.fx.clearPending();
    }
    this.lastPlayedTick = frame.tick;
  }

  get currentTick(): number {
    return this.lastPlayedTick;
  }

  // ---------- events ----------
  playEvent(e: SimEvent): void {
    const v = this.views.get(e.nodeId);
    if (!v) return;
    const now = this.now;
    const px = v.group.position.x, pz = v.group.position.z;
    const R = v.radius;
    switch (e.kind) {
      case 'failure':
        this.fx.shockwave(now, px, pz, Math.max(30, R * 5), HEX.coral, 1.7);
        this.fx.burst(px, v.height * 0.5, pz, HEX.orange, 36, 14);
        break;
      case 'cascade_failure': {
        const delay = e.depth * (CASCADE_STAGGER_MS / 1000);
        const edge = this.links.edgeIndex(e.cause, e.nodeId);
        if (edge >= 0) this.links.pulse(edge, now + delay, PULSE_SEC, new THREE.Color(HEX.coral));
        else {
          // fall back to any inbound edge whose provider is the cause's neighbour
          const inb = this.links.inboundOf(e.nodeId);
          if (inb[0] !== undefined) this.links.pulse(inb[0], now + delay, PULSE_SEC, new THREE.Color(HEX.coral));
        }
        if (!this.reduced) this.fx.schedule(now + delay + PULSE_SEC * 0.9, 'shock', px, pz, 0, Math.max(10, R * 2.1), HEX.coral);
        break;
      }
      case 'backup_started': {
        const depth = Math.max(0, KIND_META[v.node.kind].rank - this.minFailedRank);
        this.fx.schedule(now + depth * (CASCADE_STAGGER_MS / 1000) + PULSE_SEC, 'shock', px, pz, 0, Math.max(10, R * 2.2), HEX.gold);
        break;
      }
      case 'backup_exhausted':
        this.fx.shockwave(now, px, pz, Math.max(14, R * 2.8), HEX.orange, 1.2);
        break;
      case 'restored': {
        this.fx.schedule(now, 'sparkle', px, pz, v.height * 0.4, Math.max(8, R * 1.2), HEX.turquoise);
        for (const ei of this.links.inboundOf(e.nodeId)) {
          const from = this.links.edges[ei]!.from;
          const pv = this.views.get(from);
          if (pv && FUNCTIONAL.has(pv.target.state)) {
            this.links.pulse(ei, now, PULSE_SEC, new THREE.Color(HEX.turquoise));
            break;
          }
        }
        break;
      }
      case 'repair_started':
        this.fx.shockwave(now, px, pz, Math.max(8, R * 1.6), HEX.cyan, 0.9);
        break;
      case 'repair_completed':
        this.fx.burst(px, v.height * 0.5, pz, HEX.gold, 40, 12);
        this.fx.shockwave(now, px, pz, Math.max(14, R * 2.8), HEX.turquoise, 1.2);
        break;
      case 'refueled':
      case 'generator_deployed':
        this.fx.burst(px, 3, pz, HEX.gold, 22, 8);
        break;
      default:
        break;
    }
  }

  highlightNodes(ids: readonly NodeId[]): void {
    const set = new Set(ids);
    for (const v of this.views.values()) v.setHighlight(set.has(v.id));
  }
  setHover(id: NodeId | null): void {
    for (const v of this.views.values()) v.setHover(v.id === id);
  }

  setPlanPreview(p: PlanPreview | null, slot: 'a' | 'b' | 'single'): void {
    this.routes.set(p, slot);
  }

  // ---------- per frame ----------
  private readonly camPos = new THREE.Vector3();
  update(dt: number, cam?: THREE.Vector3): void {
    if (cam) this.camPos.copy(cam);
    this.time += dt;
    this.now = this.time;
    const t = this.time;
    for (const v of this.views.values()) {
      const cd = Math.hypot(this.camPos.x - v.group.position.x, this.camPos.y, this.camPos.z - v.group.position.z);
      v.update(dt, t, this.now, cd);
      this.fx.setEmitter(v.id, v.isFailed, v.group.position.x, v.height * 0.8, v.group.position.z, v.radius);
    }
    for (const e of this.links.edges) {
      const pv = this.views.get(e.from);
      if (pv) this.links.setDead(e.index, !FUNCTIONAL.has(pv.shown.state));
    }
    this.links.update(this.now, this.camPos);
    this.fx.update(dt, this.now);
    this.crews.update(dt, t);
    this.routes.update(t);
    this.sky.update(t);
    this.fabric.update(dt, t, this.views);
    this.traffic.update(dt);
    const wu = this.terrain.waterUniforms['uTime'];
    if (wu) wu.value = t;
  }

  dispose(): void {
    for (const d of this.disposers.splice(0)) d();
    this.root.clear();
  }
}

export { nodeRadius };

/**
 * Perf: node models are built per node (so state-driven materials stay per node), but most of their parts use
 * shared, state-independent materials. Those static parts are baked into world space and merged into ONE mesh per
 * shared material across the whole city, which cuts several hundred draw calls to a few dozen.
 * Meshes with per-node materials (accent, lamp, building windows), instanced meshes and the pick proxy stay as-is.
 */
export function mergeStaticNodeMeshes(views: Iterable<NodeView>, shared: ReadonlySet<THREE.Material>): THREE.Group {
  const out = new THREE.Group();
  const buckets = new Map<string, { mat: THREE.Material; cast: boolean; receive: boolean; geos: THREE.BufferGeometry[] }>();
  const victims: THREE.Mesh[] = [];
  for (const v of views) {
    v.group.updateMatrixWorld(true);
    v.group.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh || (m as unknown as THREE.InstancedMesh).isInstancedMesh || !m.visible) return;
      const mat = m.material as THREE.Material;
      if (Array.isArray(m.material) || !shared.has(mat)) return;
      let g = m.geometry.clone().applyMatrix4(m.matrixWorld);
      if (g.index) {
        const ni = g.toNonIndexed();
        g.dispose();
        g = ni;
      }
      for (const name of Object.keys(g.attributes)) if (name !== 'position' && name !== 'normal' && name !== 'uv') g.deleteAttribute(name);
      if (!g.attributes['uv']) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array((g.attributes['position'] as THREE.BufferAttribute).count * 2), 2));
      if (!g.attributes['normal']) g.computeVertexNormals();
      g.morphAttributes = {};
      const key = `${mat.uuid}|${m.castShadow ? 1 : 0}${m.receiveShadow ? 1 : 0}`;
      let b = buckets.get(key);
      if (!b) buckets.set(key, (b = { mat, cast: m.castShadow, receive: m.receiveShadow, geos: [] }));
      b.geos.push(g);
      victims.push(m);
    });
  }
  for (const b of buckets.values()) {
    const g = mergeGeometries(b.geos, false);
    for (const x of b.geos) x.dispose();
    if (!g) continue;
    const mesh = new THREE.Mesh(g, b.mat);
    mesh.castShadow = b.cast;
    mesh.receiveShadow = b.receive;
    mesh.name = `static:${b.mat.name || 'shared'}`;
    out.add(mesh);
  }
  for (const m of victims) {
    m.removeFromParent();
    m.geometry.dispose();
  }
  return out;
}
