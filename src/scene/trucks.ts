/** Utility truck model (exaggerated scale so crews read from the overview camera). */
import * as THREE from 'three';
import { Bag } from './geom';
import type { Mats } from './kinds/util';

export interface TruckParts {
  readonly group: THREE.Group;
  readonly beacon: THREE.Mesh;
  readonly boom: THREE.Object3D;
}

export function createTruck(mats: Mats, beaconMat: THREE.Material, tint: THREE.MeshStandardMaterial = mats.truckOrange): TruckParts {
  const b = new Bag();
  // length along +z (forward), scale ~ 4x real
  b.box('tint', 2.0, 1.1, 3.4, 0, 0.55, -0.9, 0, 0.18);
  b.box('white', 2.0, 1.3, 1.7, 0, 0.55, 1.45, 0, 0.2);
  b.box('glass', 1.7, 0.55, 0.12, 0, 1.25, 2.3, 0, 0.04);
  b.box('white', 2.1, 0.22, 3.5, 0, 1.55, -0.9, 0, 0.05);
  const group = new THREE.Group();
  const merged = new THREE.Group();
  b.build({ tint, white: mats.truckWhite, glass: mats.glass }, merged, false, false);
  merged.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) o.castShadow = false;
  });
  group.add(merged);
  const wheels = new Bag();
  for (const [x, z] of [[-1.05, 1.6], [1.05, 1.6], [-1.05, -1.7], [1.05, -1.7]] as const) wheels.place('tire', new THREE.CylinderGeometry(0.55, 0.55, 0.45, 16), x, 0.55, z, 0, 0, Math.PI / 2);
  wheels.build({ tire: mats.tire }, group, false, false);
  const boom = new THREE.Group();
  boom.position.set(0, 1.7, -1.6);
  const arm = new Bag().box('white', 0.35, 0.35, 3.6, 0, 0, 1.6, 0, 0.05).box('white', 0.8, 0.5, 0.8, 0, -0.2, 3.6, 0, 0.1);
  arm.build({ white: mats.truckWhite }, boom, false, false);
  boom.rotation.x = 0.1;
  group.add(boom);
  const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.34, 10, 8), beaconMat);
  beacon.position.set(0, 1.95, 1.2);
  group.add(beacon);
  return { group, beacon, boom };
}
