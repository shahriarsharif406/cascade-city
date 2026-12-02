/** Crew vehicles: follow CrewFrame (from -> to, progress) with smoothing; work animation + beacon. */
import * as THREE from 'three';
import type { CrewFrame, Vec2 } from '../contracts';
import type { Fx } from './fx';
import type { Mats } from './kinds/util';
import { createTruck, type TruckParts } from './trucks';
import { HEX } from './palette';

interface TruckState {
  readonly parts: TruckParts;
  tx: number;
  tz: number;
  heading: number;
  targetHeading: number;
  phase: CrewFrame['phase'];
  placed: boolean;
  sparkAcc: number;
}

const TINTS: readonly number[] = [0xff8a3d, 0xffc94a, 0x00c2d1, 0x1de9b6, 0xff5e62, 0xffa75e, 0x6ad5e0, 0xffd978];

export class CrewLayer {
  readonly group = new THREE.Group();
  private readonly trucks = new Map<string, TruckState>();
  private readonly beaconMat = new THREE.MeshBasicMaterial({ color: HEX.orange, toneMapped: false });
  private readonly tintMats: THREE.MeshStandardMaterial[] = [];
  reduced = false;

  constructor(
    private readonly mats: Mats,
    private readonly depot: Vec2,
    private readonly radiusOf: (id: string) => number,
    private readonly posOf: (id: string) => Vec2 | null,
    private readonly fx: Fx,
  ) {
    this.group.name = 'crews';
  }

  private get(id: string, index: number): TruckState {
    let t = this.trucks.get(id);
    if (!t) {
      const tint = this.mats.truckOrange.clone();
      tint.color.setHex(TINTS[index % TINTS.length]!);
      this.tintMats.push(tint);
      const parts = createTruck(this.mats, this.beaconMat, tint);
      t = { parts, tx: this.depot.x, tz: this.depot.z, heading: 0, targetHeading: 0, phase: 'idle', placed: false, sparkAcc: 0 };
      parts.group.position.set(this.depot.x + index * 3.2, 0.2, this.depot.z + 6);
      this.group.add(parts.group);
      this.trucks.set(id, t);
    }
    return t;
  }

  /** Apply crew frames; `snap` jumps instead of gliding (scrubber). */
  apply(crews: readonly CrewFrame[], snap: boolean): void {
    for (let i = 0; i < crews.length; i++) {
      const c = crews[i]!;
      const t = this.get(c.crewId, i);
      let x = c.to.x, z = c.to.z;
      let hx = t.targetHeading;
      if (c.phase !== 'idle' && c.targetNodeId) {
        const tp = this.posOf(c.targetNodeId) ?? c.to;
        const stop = this.radiusOf(c.targetNodeId) * 0.85 + 3;
        const dx = c.from.x - tp.x, dz = c.from.z - tp.z;
        const dl = Math.hypot(dx, dz) || 1;
        const ex = tp.x + (dx / dl) * stop, ez = tp.z + (dz / dl) * stop;
        if (c.phase === 'travel') {
          x = c.from.x + (ex - c.from.x) * c.progress;
          z = c.from.z + (ez - c.from.z) * c.progress;
          hx = Math.atan2(ex - c.from.x, ez - c.from.z);
        } else {
          x = ex;
          z = ez;
          hx = Math.atan2(tp.x - ex, tp.z - ez);
        }
      }
      t.tx = x;
      t.tz = z;
      t.targetHeading = hx;
      t.phase = c.phase;
      if (snap || !t.placed) {
        t.parts.group.position.x = x;
        t.parts.group.position.z = z;
        t.heading = hx;
        t.placed = true;
      }
    }
  }

  update(dt: number, time: number): void {
    const k = 1 - Math.exp(-dt * 5);
    for (const t of this.trucks.values()) {
      const g = t.parts.group;
      g.position.x += (t.tx - g.position.x) * k;
      g.position.z += (t.tz - g.position.z) * k;
      let dh = t.targetHeading - t.heading;
      dh = Math.atan2(Math.sin(dh), Math.cos(dh));
      t.heading += dh * k;
      g.rotation.y = t.heading;
      const active = t.phase !== 'idle';
      t.parts.beacon.visible = active && Math.sin(time * 10) > -0.2;
      t.parts.boom.rotation.x = t.phase === 'work' ? -0.65 + Math.sin(time * 3) * 0.08 : 0.1;
      if (t.phase === 'work' && !this.reduced) {
        t.sparkAcc += dt * 6;
        while (t.sparkAcc > 1) {
          t.sparkAcc -= 1;
          this.fx.burst(g.position.x + Math.sin(t.heading) * 4, 3.4, g.position.z + Math.cos(t.heading) * 4, HEX.gold, 3, 5);
        }
      }
    }
  }

  dispose(): void {
    for (const t of this.trucks.values()) t.parts.group.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) m.geometry.dispose();
    });
    for (const m of this.tintMats) m.dispose();
    this.beaconMat.dispose();
  }
}
