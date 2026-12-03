/**
 * createScene(): SceneAPI implementation (WebGL layer). The Node-safe scene graph lives in graph.ts.
 * Owner: Coder B.
 */
import * as THREE from 'three';
import type {
  CameraShot, CityGraph, LightingPreset, NodeId, NodeVisualDetail, NodeVisualState, PlanPreview, SceneAPI, SceneOptions, SimEvent, TickFrame, Unsubscribe,
} from '../contracts';
import { CameraRig } from './camera';
import { SceneGraph } from './graph';
import { LIGHTING } from './sky';
import type { Quality } from './quality';
import { QUALITY } from './quality';

export interface SceneStats {
  readonly fps: number;
  readonly frameMs: number;
  readonly drawCalls: number;
  readonly triangles: number;
  readonly quality: Quality;
}

export interface SceneExtras {
  setQuality(q: Quality): void;
  setReducedMotion(on: boolean): void;
  setLinksVisible(on: boolean): void;
  getStats(): SceneStats;
  getQuality(): Quality;
  /** Slow cinematic orbit around the look-at point (off with reduced motion). */
  setAutoOrbit(on: boolean): void;
  /** Called every ~1.5 s with average fps (for auto quality). */
  onPerf(cb: (fps: number) => void): Unsubscribe;
  /** Test/debug hook: the scene graph (null before mount). */
  debugGraph(): SceneGraph | null;
  /** Test/debug hook: jump the camera to an orbit pose (radians). */
  debugPose(az: number, polar: number, dist: number, tx: number, ty: number, tz: number): void;
}
export type Scene3D = SceneAPI & SceneExtras;

export function createScene(): Scene3D {
  let host: HTMLElement | null = null;
  let canvas: HTMLCanvasElement | null = null;
  let renderer: THREE.WebGLRenderer | null = null;
  let graph: SceneGraph | null = null;
  let rig: CameraRig | null = null;
  let city: CityGraph | null = null;
  let envTarget: THREE.WebGLRenderTarget | null = null;
  let raf = 0;
  let ro: ResizeObserver | null = null;
  let disposed = false;
  let quality: Quality = 'medium';
  let lighting: LightingPreset = 'golden_hour';
  let reduced = false;
  let maxPR = 2;
  let linksVisible = true;
  let lastFrame: TickFrame | null = null;
  let lastPreviews: Partial<Record<'a' | 'b' | 'single', PlanPreview>> = {};
  let highlighted: readonly NodeId[] = [];
  const clickCbs = new Set<(id: NodeId) => void>();
  const hoverCbs = new Set<(id: NodeId | null) => void>();
  const perfCbs = new Set<(fps: number) => void>();
  let hoverId: NodeId | null = null;
  const stats = { fps: 60, frameMs: 16, drawCalls: 0, triangles: 0 };
  const shake = { x: 0, y: 0 };
  const raycaster = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  let pointer: { x: number; y: number } | null = null;
  let down: { x: number; y: number } | null = null;
  const tmpV = new THREE.Vector3();
  const listeners: (() => void)[] = [];

  const rebuildEnvironment = () => {
    if (!renderer || !graph) return;
    envTarget?.dispose();
    const envScene = new THREE.Scene();
    const dome = graph.sky.dome.clone();
    dome.position.set(0, 0, 0);
    envScene.add(dome);
    const pm = new THREE.PMREMGenerator(renderer);
    envTarget = pm.fromScene(envScene, 0, 1, 2000);
    pm.dispose();
    graph.root.environment = envTarget.texture;
    graph.root.environmentIntensity = lighting === 'day' ? 0.5 : 0.62;
  };

  const applyLighting = () => {
    if (!renderer || !graph) return;
    graph.setLighting(lighting);
    renderer.toneMappingExposure = LIGHTING[lighting].exposure;
    rebuildEnvironment();
    renderer.shadowMap.needsUpdate = true;
  };

  const buildGraph = () => {
    if (!city || !renderer || !host) return;
    graph?.dispose();
    const cfg = QUALITY[quality];
    graph = new SceneGraph(city, { quality, reducedMotion: reduced, lighting });
    graph.sky.fitShadow(city.extent, cfg.shadowMap, cfg.shadows);
    renderer.shadowMap.enabled = cfg.shadows;
    renderer.shadowMap.needsUpdate = true;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, cfg.pixelRatioCap, maxPR));
    graph.links.setVisible(linksVisible);
    applyLighting();
    const g = graph;
    if (!rig) {
      rig = new CameraRig(canvas!, city.extent, (id) => {
        const v = g.views.get(id);
        return v ? { x: v.group.position.x, z: v.group.position.z, height: v.height, radius: v.radius } : null;
      });
    }
    rig.reduced = reduced;
    if (lastFrame) g.applyFrame(lastFrame, false);
    for (const [slot, p] of Object.entries(lastPreviews) as ['a' | 'b' | 'single', PlanPreview][]) g.setPlanPreview(p, slot);
    g.highlightNodes(highlighted);
    onResize();
  };

  const onResize = () => {
    if (!host || !renderer || !rig) return;
    const w = Math.max(2, host.clientWidth), h = Math.max(2, host.clientHeight);
    renderer.setSize(w, h, false);
    rig.resize(w, h);
    graph?.fx.setPixelScale(rig.pixelScale(h * renderer.getPixelRatio()));
  };

  const pick = (): NodeId | null => {
    if (!graph || !rig || !pointer || !canvas) return null;
    const r = canvas.getBoundingClientRect();
    ndc.set(((pointer.x - r.left) / r.width) * 2 - 1, -(((pointer.y - r.top) / r.height) * 2 - 1));
    raycaster.setFromCamera(ndc, rig.camera);
    const hits = raycaster.intersectObjects(graph.pickTargets as THREE.Object3D[], false);
    const o = hits[0]?.object;
    return o ? ((o.userData['pickNodeId'] as string | undefined) ?? null) : null;
  };

  let last = 0;
  let acc = 0, accN = 0, accT = 0;
  const loop = (t: number) => {
    if (disposed) return;
    raf = requestAnimationFrame(loop);
    if (!renderer || !graph || !rig) return;
    const raw = last ? (t - last) / 1000 : 0.016;
    const dt = Math.min(0.05, raw);
    last = t;
    graph.update(dt, rig.camera.position);
    // camera shots run on wall-clock time so a slow GPU still lands the shot on schedule
    rig.update(Math.min(0.25, raw));
    graph.sky.dome.position.copy(rig.camera.position);
    graph.fx.shakeOffset(graph.now, shake);
    rig.camera.position.x += shake.x;
    rig.camera.position.y += shake.y;
    renderer.render(graph.root, rig.camera);
    rig.camera.position.x -= shake.x;
    rig.camera.position.y -= shake.y;
    stats.drawCalls = renderer.info.render.calls;
    stats.triangles = renderer.info.render.triangles;
    acc += raw;
    accN++;
    accT += raw;
    if (accT > 1.5) {
      stats.frameMs = (acc / accN) * 1000;
      stats.fps = accN / acc;
      for (const cb of perfCbs) cb(stats.fps);
      acc = accN = 0;
      accT = 0;
    }
    if (pointer) {
      const id = pick();
      if (id !== hoverId) {
        hoverId = id;
        graph.setHover(id);
        if (canvas) canvas.style.cursor = id ? 'pointer' : 'grab';
        for (const cb of hoverCbs) cb(id);
      }
    }
  };

  const on = <K extends keyof HTMLElementEventMap>(el: HTMLElement, type: K, fn: (e: HTMLElementEventMap[K]) => void) => {
    el.addEventListener(type, fn as EventListener);
    listeners.push(() => el.removeEventListener(type, fn as EventListener));
  };

  const api: Scene3D = {
    async mount(el, c, opts?: SceneOptions) {
      disposed = false;
      host = el;
      city = c;
      quality = opts?.quality ?? 'medium';
      lighting = opts?.lighting ?? 'golden_hour';
      reduced = opts?.reducedMotion ?? false;
      maxPR = opts?.maxPixelRatio ?? 2;
      canvas = document.createElement('canvas');
      canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;display:block;touch-action:none;outline:none';
      canvas.tabIndex = -1;
      canvas.setAttribute('aria-label', '3D city view');
      el.append(canvas);
      renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance', alpha: false });
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.shadowMap.type = THREE.PCFShadowMap;
      renderer.shadowMap.autoUpdate = false;
      renderer.setClearColor(0xffd9a8, 1);
      buildGraph();
      on(canvas, 'pointermove', (e) => {
        pointer = { x: e.clientX, y: e.clientY };
      });
      on(canvas, 'pointerleave', () => {
        pointer = null;
        if (hoverId !== null) {
          hoverId = null;
          graph?.setHover(null);
          for (const cb of hoverCbs) cb(null);
        }
      });
      on(canvas, 'pointerdown', (e) => {
        down = { x: e.clientX, y: e.clientY };
        pointer = { x: e.clientX, y: e.clientY };
      });
      on(canvas, 'pointerup', (e) => {
        if (!down) return;
        const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y);
        down = null;
        if (moved > 5) return;
        pointer = { x: e.clientX, y: e.clientY };
        const id = pick();
        if (id) for (const cb of clickCbs) cb(id);
      });
      ro = new ResizeObserver(onResize);
      ro.observe(el);
      onResize();
      await new Promise<void>((resolve) => {
        raf = requestAnimationFrame((t) => {
          loop(t);
          resolve();
        });
      });
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      cancelAnimationFrame(raf);
      ro?.disconnect();
      for (const l of listeners.splice(0)) l();
      graph?.dispose();
      graph = null;
      rig?.dispose();
      rig = null;
      envTarget?.dispose();
      envTarget = null;
      renderer?.dispose();
      renderer = null;
      canvas?.remove();
      canvas = null;
      host = null;
      clickCbs.clear();
      hoverCbs.clear();
      perfCbs.clear();
    },
    setNodeVisualState(id: NodeId, state: NodeVisualState, detail?: NodeVisualDetail) {
      graph?.setNodeVisualState(id, state, detail);
    },
    applyFrame(frame: TickFrame) {
      lastFrame = frame;
      graph?.applyFrame(frame, true);
    },
    playCascadeEvent(event: SimEvent) {
      graph?.playEvent(event);
    },
    setTimeline(_tick: number, frame: TickFrame) {
      lastFrame = frame;
      graph?.applyFrame(frame, false);
    },
    onNodeClick(cb) {
      clickCbs.add(cb);
      return () => clickCbs.delete(cb);
    },
    onNodeHover(cb) {
      hoverCbs.add(cb);
      return () => hoverCbs.delete(cb);
    },
    focusNode(id) {
      void rig?.focusNode(id);
    },
    highlightNodes(ids) {
      highlighted = ids;
      graph?.highlightNodes(ids);
    },
    setPlanPreview(preview, slot) {
      if (preview) {
        lastPreviews[preview.slot] = preview;
        graph?.setPlanPreview(preview, preview.slot);
        return;
      }
      const all: ('a' | 'b' | 'single')[] = slot ? [slot] : ['a', 'b', 'single'];
      for (const s of all) {
        delete lastPreviews[s];
        graph?.setPlanPreview(null, s);
      }
    },
    playShot(shot: CameraShot, target?: NodeId) {
      return rig ? rig.playShot(shot, target) : Promise.resolve();
    },
    setLighting(preset) {
      lighting = preset;
      applyLighting();
    },
    projectNode(id) {
      if (!graph || !rig || !host) return null;
      const v = graph.views.get(id);
      if (!v) return null;
      tmpV.set(v.group.position.x, v.height * 0.9, v.group.position.z).project(rig.camera);
      if (tmpV.z > 1 || tmpV.z < -1) return null;
      const w = host.clientWidth, h = host.clientHeight;
      const x = ((tmpV.x + 1) / 2) * w, y = ((1 - tmpV.y) / 2) * h;
      if (x < -20 || y < -20 || x > w + 20 || y > h + 20) return null;
      return { x, y };
    },
    setQuality(q) {
      if (q === quality) return;
      quality = q;
      buildGraph();
    },
    getQuality: () => quality,
    setAutoOrbit(on) {
      if (rig) {
        rig.controls.autoRotate = on && !reduced;
        rig.controls.autoRotateSpeed = 0.6;
      }
    },
    setReducedMotion(on) {
      reduced = on;
      graph?.setReduced(on);
      if (rig) rig.reduced = on;
    },
    setLinksVisible(on) {
      linksVisible = on;
      graph?.links.setVisible(on);
    },
    getStats: () => ({ fps: stats.fps, frameMs: stats.frameMs, drawCalls: stats.drawCalls, triangles: stats.triangles, quality }),
    onPerf(cb) {
      perfCbs.add(cb);
      return () => perfCbs.delete(cb);
    },
    debugGraph: () => graph,
    debugPose: (az, polar, dist, tx, ty, tz) => rig?.jump(az, polar, dist, tx, ty, tz),
  };
  return api;
}
