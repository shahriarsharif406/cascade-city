import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { districtLayout, nodeRadius } from '../layout';
import { makePlateMaterial } from '../materials';
import type { KindBuilder } from './util';

const TONES = [0xf6e3c0, 0xefcfa0, 0xe9b98a, 0xfbf0dc, 0x9fdbe2, 0x86cfd8, 0xf1b99f, 0xe8ecd8, 0xf9dcae, 0xd9a47a, 0xffffff, 0xb6e3c8];

/** Instanced downtown block: bodies + upper tiers + roof caps + street lamps on a paved plate. */
export const buildDistrict: KindBuilder = ({ view, citySeed, newBuildingMat }) => {
  const node = view.node;
  const lay = districtLayout(node, citySeed);
  const R = nodeRadius(node);
  const g = view.group; // districts are unscaled, build directly in world-aligned local space
  const parent = view.body;
  parent.scale.setScalar(1);

  const plate = new THREE.Mesh(
    new THREE.CylinderGeometry(R * 1.04, R * 1.1, 3.2, 56, 1),
    makePlateMaterial(lay.cell, lay.streetFrac, node.position.x, node.position.z),
  );
  plate.position.y = -1.6 + 0.16;
  plate.receiveShadow = true;
  plate.name = 'plate';
  parent.add(plate);

  const bm = newBuildingMat(0xffffff);
  view.litUniforms.push(bm.lit);
  const n = lay.lots.length;
  const unit = new RoundedBoxGeometry(1, 1, 1, 1, 0.04);
  const body = new THREE.InstancedMesh(unit, bm.material, n);
  const tiers = lay.lots.filter((l) => l.tierH > 0);
  const tier = new THREE.InstancedMesh(unit, bm.material, Math.max(1, tiers.length));
  const caps = new THREE.InstancedMesh(unit, new THREE.MeshStandardMaterial({ color: 0xcdbfa6, roughness: 0.85 }), Math.max(1, n));
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const pos = new THREE.Vector3();
  const sc = new THREE.Vector3();
  const col = new THREE.Color();
  let ti = 0;
  for (let i = 0; i < n; i++) {
    const l = lay.lots[i]!;
    const x = l.x - node.position.x, z = l.z - node.position.z;
    pos.set(x, l.h / 2 + 0.16, z);
    sc.set(l.w, l.h, l.d);
    body.setMatrixAt(i, m.compose(pos, q, sc));
    col.setHex(TONES[Math.floor(l.tone * TONES.length) % TONES.length]!);
    body.setColorAt(i, col);
    if (l.tierH > 0) {
      pos.set(x, l.h + l.tierH / 2 + 0.16, z);
      sc.set(l.w * 0.62, l.tierH, l.d * 0.62);
      tier.setMatrixAt(ti, m.compose(pos, q, sc));
      tier.setColorAt(ti, col);
      ti++;
    }
    pos.set(x, l.h + l.tierH + 0.16 + 0.12, z);
    sc.set(l.w * 0.9, 0.24, l.d * 0.9);
    caps.setMatrixAt(i, m.compose(pos, q, sc));
  }
  tier.count = ti;
  for (const im of [body, tier, caps]) {
    im.instanceMatrix.needsUpdate = true;
    if (im.instanceColor) im.instanceColor.needsUpdate = true;
    im.castShadow = true;
    im.receiveShadow = true;
    im.frustumCulled = false;
    parent.add(im);
  }
  body.name = 'lots';

  // street lamps (instanced, dim with the district)
  const lampMat = new THREE.MeshBasicMaterial({ color: 0xffc45e, toneMapped: false });
  view.lampMaterial = lampMat;
  const lamps = new THREE.InstancedMesh(new THREE.SphereGeometry(0.17, 8, 6), lampMat, Math.max(1, lay.lamps.length));
  for (let i = 0; i < lay.lamps.length; i++) {
    const p = lay.lamps[i]!;
    lamps.setMatrixAt(i, m.compose(pos.set(p.x - node.position.x, 1.3, p.z - node.position.z), q, sc.set(1, 1, 1)));
  }
  lamps.count = lay.lamps.length;
  lamps.instanceMatrix.needsUpdate = true;
  lamps.frustumCulled = false;
  parent.add(lamps);
  const poles = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.04, 0.05, 1.2, 5), new THREE.MeshStandardMaterial({ color: 0xcfd8da, roughness: 0.6, metalness: 0.4 }), Math.max(1, lay.lamps.length));
  for (let i = 0; i < lay.lamps.length; i++) {
    const p = lay.lamps[i]!;
    poles.setMatrixAt(i, m.compose(pos.set(p.x - node.position.x, 0.75, p.z - node.position.z), q, sc.set(1, 1, 1)));
  }
  poles.count = lay.lamps.length;
  poles.frustumCulled = false;
  parent.add(poles);
  void g;
};
