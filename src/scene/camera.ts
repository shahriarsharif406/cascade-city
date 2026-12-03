/** Camera rig: OrbitControls with sane limits + eased shots (reveal / overview / street / focus). DOM required. */
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import type { CameraShot } from '../contracts';
import { easeInOutCubic } from './palette';

interface Pose {
  az: number;
  polar: number;
  dist: number;
  tx: number;
  ty: number;
  tz: number;
}
interface Tween {
  from: Pose;
  to: Pose;
  t: number;
  dur: number;
  resolve: () => void;
}

export interface FocusInfo {
  readonly x: number;
  readonly z: number;
  readonly height: number;
  readonly radius: number;
}

const OVERVIEW_AZ = (150 * Math.PI) / 180;

export class CameraRig {
  readonly camera: THREE.PerspectiveCamera;
  readonly controls: OrbitControls;
  reduced = false;
  private tween: Tween | null = null;
  private readonly sph = new THREE.Spherical();
  private readonly off = new THREE.Vector3();

  constructor(dom: HTMLElement, private readonly extent: number, private readonly lookup: (id: string) => FocusInfo | null) {
    this.camera = new THREE.PerspectiveCamera(42, 1, 1.5, extent * 14);
    this.controls = new OrbitControls(this.camera, dom);
    const c = this.controls;
    c.enableDamping = true;
    c.dampingFactor = 0.08;
    c.minDistance = 18;
    c.maxDistance = extent * 3.4;
    c.minPolarAngle = 0.2;
    c.maxPolarAngle = 1.46;
    c.screenSpacePanning = false;
    c.zoomSpeed = 0.8;
    c.rotateSpeed = 0.6;
    c.addEventListener('start', () => this.cancel());
    this.setPose(this.overviewPose(), true);
  }

  overviewPose(): Pose {
    return { az: OVERVIEW_AZ, polar: 1.12, dist: this.extent * 1.95, tx: 0, ty: 2, tz: 10 };
  }

  private poseNow(): Pose {
    this.off.copy(this.camera.position).sub(this.controls.target);
    this.sph.setFromVector3(this.off);
    return { az: this.sph.theta, polar: this.sph.phi, dist: this.sph.radius, tx: this.controls.target.x, ty: this.controls.target.y, tz: this.controls.target.z };
  }

  /** Debug/test hook: jump to a pose (azimuth/polar in radians). */
  jump(az: number, polar: number, dist: number, tx: number, ty: number, tz: number): void {
    this.cancel();
    this.setPose({ az, polar, dist, tx, ty, tz }, true);
  }

  private setPose(p: Pose, immediate = false): void {
    this.controls.target.set(p.tx, p.ty, p.tz);
    this.sph.set(p.dist, p.polar, p.az);
    this.off.setFromSpherical(this.sph);
    this.camera.position.copy(this.controls.target).add(this.off);
    this.camera.lookAt(this.controls.target);
    if (immediate) this.controls.update();
  }

  private cancel(): void {
    if (this.tween) {
      const r = this.tween.resolve;
      this.tween = null;
      r();
    }
  }

  private go(to: Pose, durMs: number): Promise<void> {
    this.cancel();
    if (this.reduced || durMs <= 0) {
      this.setPose(to, true);
      return Promise.resolve();
    }
    const from = this.poseNow();
    // shortest way around
    let d = to.az - from.az;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    const target: Pose = { ...to, az: from.az + d };
    return new Promise<void>((resolve) => {
      this.tween = { from, to: target, t: 0, dur: durMs / 1000, resolve };
    });
  }

  get busy(): boolean {
    return this.tween !== null;
  }

  update(dt: number): void {
    const tw = this.tween;
    if (tw) {
      tw.t += dt;
      const k = Math.min(1, tw.t / tw.dur);
      const e = easeInOutCubic(k);
      const f = tw.from, o = tw.to;
      this.setPose({
        az: f.az + (o.az - f.az) * e, polar: f.polar + (o.polar - f.polar) * e, dist: f.dist + (o.dist - f.dist) * e,
        tx: f.tx + (o.tx - f.tx) * e, ty: f.ty + (o.ty - f.ty) * e, tz: f.tz + (o.tz - f.tz) * e,
      });
      if (k >= 1) {
        this.tween = null;
        tw.resolve();
      }
    }
    // keep the look-at point inside the city
    const t = this.controls.target, lim = this.extent * 1.1;
    t.x = Math.max(-lim, Math.min(lim, t.x));
    t.z = Math.max(-lim, Math.min(lim, t.z));
    t.y = Math.max(0, Math.min(60, t.y));
    this.controls.update();
  }

  focusPose(id: string): Pose | null {
    const n = this.lookup(id);
    if (!n) return null;
    const cur = this.poseNow();
    const dist = Math.max(48, Math.min(this.extent * 1.2, n.radius * 5.2 + n.height * 1.6 + 22));
    return { az: cur.az, polar: 1.08, dist, tx: n.x, ty: Math.min(n.height * 0.35, 12), tz: n.z };
  }

  focusNode(id: string | null): Promise<void> {
    if (id === null) return this.go(this.overviewPose(), 1800);
    const p = this.focusPose(id);
    return p ? this.go(p, 1700) : Promise.resolve();
  }

  playShot(shot: CameraShot, targetId?: string): Promise<void> {
    switch (shot) {
      case 'reveal': {
        // low, wide orbit-in from across the river that settles into a framed overview
        const start: Pose = { az: OVERVIEW_AZ + 1.9, polar: 1.43, dist: this.extent * 2.9, tx: 0, ty: 6, tz: 0 };
        this.setPose(start, true);
        const end = this.overviewPose();
        return this.go({ ...end, dist: end.dist * 0.94 }, 5600);
      }
      case 'overview':
        return this.go(this.overviewPose(), 2200);
      case 'street': {
        const n = targetId ? this.lookup(targetId) : null;
        const cur = this.poseNow();
        return this.go({ az: cur.az + 0.7, polar: 1.4, dist: 62, tx: n?.x ?? 0, ty: 4, tz: n?.z ?? 0 }, 3200);
      }
      case 'focus': {
        const p = targetId ? this.focusPose(targetId) : null;
        return p ? this.go(p, 1900) : this.go(this.overviewPose(), 1600);
      }
    }
  }

  resize(w: number, h: number): void {
    this.camera.aspect = w / Math.max(1, h);
    this.camera.updateProjectionMatrix();
  }

  /** Pixel scale for point sprites: pixels per world unit at distance 1. */
  pixelScale(viewportH: number): number {
    return (viewportH * 0.5) / Math.tan((this.camera.fov * Math.PI) / 360);
  }

  dispose(): void {
    this.cancel();
    this.controls.dispose();
  }
}
