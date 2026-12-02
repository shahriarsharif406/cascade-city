import * as THREE from 'three';
import { Bag } from '../geom';
import { dishProfile, type KindBuilder } from './util';

export const buildHospital: KindBuilder = ({ mats, view, newBuildingMat }) => {
  const bm = newBuildingMat(0xfff7ea);
  view.litUniforms.push(bm.lit);
  const walls = new Bag();
  walls.box('w', 6, 9.6, 5, 0, 0.1, -0.5, 0, 0.18);
  walls.box('w', 3.8, 5.8, 10.5, -5.0, 0.1, 0.2, 0, 0.16);
  walls.box('w', 3.8, 5.8, 10.5, 5.0, 0.1, 0.2, 0, 0.16);
  walls.box('w', 6.2, 3.4, 4, 0, 0.1, 3.2, 0, 0.14);
  view.body.add(walls.build({ w: bm.material }));
  const b = new Bag();
  // roofs + helipad
  b.box('paleStone', 6.4, 0.3, 5.4, 0, 9.7, -0.5, 0, 0.06);
  b.box('paleStone', 4.1, 0.3, 10.8, -5.0, 5.9, 0.2, 0, 0.06);
  b.box('paleStone', 4.1, 0.3, 10.8, 5.0, 5.9, 0.2, 0, 0.06);
  b.cyl('steelDark', 2.3, 2.3, 0.2, 0, 10.0, -0.5, 40);
  b.torus('yellow', 1.95, 0.09, 0, 10.2, -0.5);
  b.box('yellow', 0.3, 0.06, 2.0, -0.55, 10.2, -0.5, 0, 0.01);
  b.box('yellow', 0.3, 0.06, 2.0, 0.55, 10.2, -0.5, 0, 0.01);
  b.box('yellow', 1.1, 0.06, 0.3, 0, 10.2, -0.5, 0, 0.01);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    b.sphere('accent', 0.1, Math.cos(a) * 2.2, 10.2, -0.5 + Math.sin(a) * 2.2, 1, 1, 1, 8);
  }
  // coral cross on the tower facade and on the wing roofs
  b.box('coral', 1.0, 3.4, 0.3, 0, 5.2, 2.15, 0, 0.04);
  b.box('coral', 3.4, 1.0, 0.3, 0, 6.4, 2.15, 0, 0.04);
  b.box('coral', 0.8, 0.12, 3.0, -5.0, 6.2, 0.2, 0, 0.02);
  b.box('coral', 3.0, 0.12, 0.8, -5.0, 6.2, 0.2, 0, 0.02);
  // entrance canopy
  b.box('paleStone', 6.6, 0.3, 2.6, 0, 2.5, 5.7, 0, 0.05);
  for (const x of [-2.9, 2.9]) b.cyl('steel', 0.14, 0.14, 2.4, x, 0.1, 6.7, 10);
  // ambulances
  for (const x of [-2.0, 1.2]) {
    b.box('truckWhite', 1.2, 1.1, 2.7, x, 0.4, 8.0, 0, 0.12);
    b.box('red', 1.24, 0.22, 2.74, x, 0.85, 8.0, 0, 0.03);
    b.box('red', 0.9, 0.16, 0.3, x, 1.5, 7.6, 0, 0.03);
    b.cyl('tire', 0.28, 0.28, 0.2, x - 0.62, 0.28, 7.3, 14);
    b.cyl('tire', 0.28, 0.28, 0.2, x + 0.62, 0.28, 7.3, 14);
    b.cyl('tire', 0.28, 0.28, 0.2, x - 0.62, 0.28, 8.8, 14);
    b.cyl('tire', 0.28, 0.28, 0.2, x + 0.62, 0.28, 8.8, 14);
  }
  // generator shed (backup)
  b.box('steel', 2.2, 1.6, 1.5, 7.2, 0.1, -6.2, 0, 0.1);
  b.cyl('steelDark', 0.15, 0.15, 2.2, 7.6, 1.6, -6.2, 8);
  // parking / forecourt
  b.box('asphalt', 11, 0.1, 5, 0, 0, 9.1, 0, 0.02);
  view.body.add(b.build({ ...mats, accent: view.accent }));
};

export const buildTelecom: KindBuilder = ({ mats, view }) => {
  const b = new Bag();
  const H = 22, base = 2.0, top = 0.28;
  const legAt = (i: number, y: number) => {
    const r = base + (top - base) * (y / H);
    const a = (i / 3) * Math.PI * 2 + Math.PI / 6;
    return [Math.cos(a) * r, Math.sin(a) * r] as const;
  };
  const seg = 2.4;
  const levels: number[] = [];
  for (let y = 0; y <= H + 0.01; y += seg) levels.push(y);
  for (let i = 0; i < 3; i++) {
    const [x0, z0] = legAt(i, 0), [x1, z1] = legAt(i, H);
    b.strut('steel', 0.13, x0, 0, z0, x1, H, z1, 8);
    b.box('concrete', 0.9, 0.5, 0.9, x0, 0, z0, 0, 0.1);
  }
  for (let k = 0; k < levels.length - 1; k++) {
    const y0 = levels[k]!, y1 = levels[k + 1]!;
    for (let i = 0; i < 3; i++) {
      const j = (i + 1) % 3;
      const [ax, az] = legAt(i, y0), [bx, bz] = legAt(j, y0), [cx, cz] = legAt(i, y1), [dx, dz] = legAt(j, y1);
      b.strut('steel', 0.055, ax, y0, az, bx, y0, bz, 5);
      b.strut('steel', 0.05, ax, y0, az, dx, y1, dz, 4);
      if (k % 2 === 0) b.strut('steel', 0.05, bx, y0, bz, cx, y1, cz, 4);
    }
  }
  // platforms, panel antennas, dishes
  b.cyl('steelDark', 1.3, 1.3, 0.14, 0, 15.0, 0, 6);
  b.cyl('steelDark', 0.9, 0.9, 0.12, 0, 19.2, 0, 6);
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2;
    b.box('whiteShell', 0.22, 1.9, 0.5, Math.cos(a) * 1.0, 16.2, Math.sin(a) * 1.0, -a + Math.PI / 2, 0.05);
    b.box('whiteShell', 0.22, 1.5, 0.45, Math.cos(a + 0.9) * 0.62, 20.0, Math.sin(a + 0.9) * 0.62, -(a + 0.9) + Math.PI / 2, 0.05);
  }
  for (const [y, a] of [[12.6, 0.4], [9.6, 2.5]] as const) {
    const rx = Math.cos(a) * 1.5, rz = Math.sin(a) * 1.5;
    b.place('whiteShell', new THREE.LatheGeometry(dishProfile(0.95, 0.35).map(([r, h]) => new THREE.Vector2(r, h)), 24), rx, y, rz, Math.PI / 2, -a + Math.PI / 2, 0);
    b.strut('steelDark', 0.04, rx, y, rz, rx - Math.cos(a) * 0.3, y, rz - Math.sin(a) * 0.3, 4);
  }
  // red/white aviation mast
  for (let i = 0; i < 4; i++) b.cyl(i % 2 ? 'stripeWhite' : 'stripeRed', 0.1, 0.12, 0.8, 0, H - 1.0 + i * 0.8, 0, 8);
  b.cyl('steelDark', 0.04, 0.04, 1.6, 0, H + 2.0, 0, 6);
  b.sphere('accent', 0.38, 0, H + 3.8, 0);
  // equipment cabin
  b.box('whiteShell', 2.4, 1.7, 1.8, 3.0, 0.1, 1.6, 0, 0.1);
  b.box('steelDark', 2.6, 0.2, 2.0, 3.0, 1.8, 1.6, 0, 0.04);
  b.box('steel', 1.0, 0.9, 0.8, 3.0, 0.1, -0.6, 0, 0.08);
  view.body.add(b.build({ ...mats, accent: view.accent }));
};

export const buildTrafficSignals: KindBuilder = ({ mats, view }) => {
  const b = new Bag();
  // crossing: asphalt cross + crosswalk bars
  b.box('asphalt', 7.4, 0.1, 2.6, 0, 0.04, 0, 0, 0.02);
  b.box('asphalt', 2.6, 0.1, 7.4, 0, 0.04, 0, 0, 0.02);
  for (let i = -3; i <= 3; i++) {
    b.box('stripeWhite', 0.22, 0.04, 1.1, -1.5, 0.12, i * 0.38, 0, 0.005);
    b.box('stripeWhite', 1.1, 0.04, 0.22, i * 0.38, 0.12, 1.5, 0, 0.005);
  }
  const pole = (x: number, z: number, ry: number) => {
    b.cyl('lampPost', 0.08, 0.12, 4.0, x, 0, z, 10);
    b.box('lampPost', 0.1, 0.1, 1.5, x - Math.sin(ry) * 0.7, 3.7, z - Math.cos(ry) * 0.7 + 0, ry, 0.01);
    const hx = x - Math.sin(ry) * 1.3, hz = z - Math.cos(ry) * 1.3;
    b.box('steelDark', 0.4, 1.15, 0.35, hx, 2.55, hz, ry, 0.06);
    b.sphere('red', 0.12, hx + Math.sin(ry) * 0.18, 3.4, hz + Math.cos(ry) * 0.18, 1, 1, 0.6, 10);
    b.sphere('yellow', 0.12, hx + Math.sin(ry) * 0.18, 3.0, hz + Math.cos(ry) * 0.18, 1, 1, 0.6, 10);
    b.sphere('lamp', 0.12, hx + Math.sin(ry) * 0.18, 2.62, hz + Math.cos(ry) * 0.18, 1, 1, 0.6, 10);
  };
  pole(1.9, 1.9, Math.PI);
  pole(-1.9, -1.9, 0);
  pole(1.9, -1.9, -Math.PI / 2);
  pole(-1.9, 1.9, Math.PI / 2);
  b.sphere('accent', 0.2, 0, 4.4, 0, 1, 1, 1, 10);
  b.cyl('lampPost', 0.05, 0.05, 4.4, 0, 0, 0, 6);
  view.body.add(b.build({ ...mats, accent: view.accent, lamp: view.lamp }));
};

export const buildFireStation: KindBuilder = ({ mats, view }) => {
  const b = new Bag();
  b.box('red', 8.0, 3.8, 5.0, 0, 0.1, 0, 0, 0.14);
  b.box('stripeWhite', 8.06, 0.35, 5.06, 0, 2.7, 0, 0, 0.04);
  b.box('steelDark', 8.4, 0.35, 5.4, 0, 3.9, 0, 0, 0.06);
  for (const x of [-2.1, 2.1]) {
    b.box('stripeWhite', 3.0, 2.7, 0.14, x, 0.1, 2.55, 0, 0.04);
    for (let k = 0; k < 5; k++) b.box('steel', 2.8, 0.05, 0.05, x, 0.4 + k * 0.5, 2.64, 0, 0.005);
  }
  b.box('glass', 1.2, 0.8, 0.1, -3.3, 2.9, 2.55, 0, 0.02);
  // hose tower
  b.box('red', 1.7, 7.4, 1.7, 3.9, 0.1, -2.0, 0, 0.12);
  b.box('steelDark', 2.0, 0.3, 2.0, 3.9, 7.5, -2.0, 0, 0.05);
  b.box('yellow', 1.0, 0.7, 0.1, 3.9, 5.5, -1.1, 0, 0.02);
  b.sphere('accent', 0.2, 3.9, 8.1, -2.0);
  // engine on the apron
  b.box('red', 1.5, 1.2, 4.2, -3.2, 0.3, 5.4, 0, 0.12);
  b.box('stripeWhite', 1.54, 0.18, 4.24, -3.2, 0.95, 5.4, 0, 0.02);
  b.box('steel', 0.5, 0.18, 3.4, -3.2, 1.5, 5.6, 0, 0.02);
  for (const dz of [-1.4, 1.4]) for (const dx of [-0.8, 0.8]) b.cyl('tire', 0.34, 0.34, 0.25, -3.2 + dx, 0.34, 5.4 + dz, 14);
  b.cyl('lampPost', 0.05, 0.05, 6, -5.6, 0, 3.4, 6);
  b.box('yellow', 1.0, 0.6, 0.04, -5.1, 5.2, 3.4, 0, 0.01);
  view.body.add(b.build({ ...mats, accent: view.accent }));
};
