/** Crew depot (service yard): garage, fence, fuel tank, parked trucks. Not a graph node. */
import * as THREE from 'three';
import type { Vec2 } from '../contracts';
import { Bag } from './geom';
import { gable, type Mats } from './kinds/util';
import { createTruck } from './trucks';

export function buildDepot(depot: Vec2, mats: Mats): THREE.Group {
  const g = new THREE.Group();
  g.name = 'depot';
  g.position.set(depot.x, 0, depot.z);
  const b = new Bag();
  b.cyl('pad', 15, 15.6, 3.2, 0, -3.0, 0, 40);
  b.box('paleStone', 13, 4.2, 6, 0, 0.1, -7.5, 0, 0.15);
  gable(b, 'terracotta', 14, 2.2, 6.8, 0, 4.3, -7.5);
  for (let i = 0; i < 3; i++) b.box('truckOrange', 3.4, 3.0, 0.15, -4 + i * 4, 0.1, -4.45, 0, 0.04);
  const f = 13;
  b.box('fence', 2 * f, 1.4, 0.12, 0, 0.1, f, 0, 0.02);
  b.box('fence', 0.12, 1.4, 2 * f, -f, 0.1, 0, 0, 0.02);
  b.box('fence', 0.12, 1.4, 2 * f, f, 0.1, 0, 0, 0.02);
  b.cyl('whiteShell', 1.6, 1.6, 3.4, 10, 0.1, -3, 24);
  b.box('yellow', 0.3, 4.6, 0.3, -6.5, 0.1, 12.6, 0, 0.04);
  b.box('yellow', 3.4, 1.2, 0.2, -6.5, 3.6, 12.6, 0, 0.04);
  g.add(b.build({ ...mats }));
  const beacon = new THREE.MeshBasicMaterial({ color: 0xff8a3d, toneMapped: false });
  for (let i = 0; i < 3; i++) {
    const t = createTruck(mats, beacon);
    t.group.position.set(-6 + i * 5.5, 0.2, 3);
    t.group.rotation.y = Math.PI * 0.12 * (i - 1);
    t.beacon.visible = false;
    g.add(t.group);
  }
  return g;
}
