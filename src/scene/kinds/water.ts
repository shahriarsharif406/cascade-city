import { Bag } from '../geom';
import { gable, type KindBuilder } from './util';

export const buildWaterPlant: KindBuilder = ({ mats, view }) => {
  const b = new Bag();
  // two circular clarifiers with water + sweep arm
  for (const [x, z] of [[-3.8, -3.2], [3.4, -3.6]] as const) {
    b.cyl('concrete', 3.2, 3.3, 1.4, x, 0, z, 40);
    b.cyl('water', 2.85, 2.85, 0.1, x, 1.35, z, 40);
    b.cyl('steelDark', 0.35, 0.35, 1.0, x, 1.4, z, 14);
    b.box('steel', 5.6, 0.12, 0.25, x, 2.35, z, 0.5, 0.02);
    b.box('steel', 0.3, 0.12, 0.3, x, 2.35, z, 0, 0.02);
    b.strut('steel', 0.1, x, 1.4, z, x, 2.4, z, 6);
    b.cyl('steelDark', 3.3, 3.3, 0.15, x, 1.4, z, 40);
  }
  // rectangular filter basins
  for (let i = 0; i < 3; i++) {
    b.box('concrete', 2.2, 1.0, 7, -6 + i * 2.5, 0, 3.4, 0, 0.06);
    b.box('water', 1.7, 0.08, 6.4, -6 + i * 2.5, 0.96, 3.4, 0, 0.02);
  }
  // treatment building (copper roof)
  b.box('paleStone', 5, 3.4, 4, 4.8, 0, 3.4, 0, 0.12);
  b.box('copper', 5.4, 0.35, 4.4, 4.8, 3.4, 3.4, 0, 0.08);
  for (let i = 0; i < 3; i++) b.box('glass', 1.1, 1.2, 0.1, 3.5 + i * 1.3, 1.1, 5.43, 0, 0.02);
  // chemical silos + pipes
  b.cyl('whiteShell', 0.9, 0.9, 4.2, 7.4, 0, -1.2, 24);
  b.cone('steelDark', 0.95, 0.7, 7.4, 4.2, -1.2, 24);
  b.cyl('whiteShell', 0.9, 0.9, 3.6, 7.4, 0, 0.8, 24);
  b.cone('steelDark', 0.95, 0.7, 7.4, 3.6, 0.8, 24);
  b.pipe('pipeTeal', 0.28, 8, 0, 0.6, -0.3, 'x');
  b.pipe('pipeTeal', 0.28, 6, -2.8, 0.6, 1.4, 'z');
  b.sphere('accent', 0.3, 4.8, 3.95, 3.4);
  view.body.add(b.build({ ...mats, accent: view.accent }));
};

export const buildPumpStation: KindBuilder = ({ mats, view }) => {
  const b = new Bag();
  b.box('paleStone', 4.4, 2.6, 3.4, -0.4, 0, 0, 0, 0.1);
  gable(b, 'terracotta', 5.0, 1.5, 3.9, -0.4, 2.6, 0);
  b.box('glass', 1.0, 1.0, 0.1, -1.6, 0.9, 1.72, 0, 0.02);
  b.box('steelDark', 1.2, 1.8, 0.12, 0.6, 0, 1.72, 0, 0.02);
  // manifold, risers, motors
  b.pipe('pipeTeal', 0.38, 5.4, 1.2, 0.8, -2.6, 'x');
  for (const x of [-0.5, 1.0, 2.5]) {
    b.pipe('pipeTeal', 0.3, 3.4, x, 1.7, -2.6, 'y');
    b.cyl('steelDark', 0.55, 0.65, 0.9, x, 0, -2.6, 16);
    b.torus('red', 0.42, 0.07, x, 3.4, -2.6);
  }
  b.pipe('pipeTeal', 0.34, 4.5, 3.6, 0.8, -0.3, 'z');
  b.sphere('accent', 0.28, -0.4, 4.35, 0);
  view.body.add(b.build({ ...mats, accent: view.accent }));
};

export const buildWaterTower: KindBuilder = ({ mats, view }) => {
  const b = new Bag();
  const n = 6;
  const baseR = 3.3, topR = 2.5, legTop = 9.2;
  const base = (i: number, r: number) => [Math.cos((i / n) * Math.PI * 2) * r, Math.sin((i / n) * Math.PI * 2) * r] as const;
  for (let i = 0; i < n; i++) {
    const [bx, bz] = base(i, baseR), [tx, tz] = base(i, topR);
    b.strut('steel', 0.2, bx, 0, bz, tx, legTop, tz, 8);
    b.cyl('concrete', 0.5, 0.6, 0.5, bx, 0, bz, 12);
    const [nx, nz] = base(i + 1, baseR), [ntx, ntz] = base(i + 1, topR);
    for (const f of [0.38, 0.72]) {
      const ax = bx + (tx - bx) * f, az = bz + (tz - bz) * f, ay = legTop * f;
      const cx = nx + (ntx - nx) * f, cz = nz + (ntz - nz) * f;
      b.strut('steel', 0.1, ax, ay, az, cx, ay, cz, 6);
    }
    // X bracing between legs
    const ay0 = legTop * 0.05, ay1 = legTop * 0.38;
    const ax0 = bx + (tx - bx) * 0.05, az0 = bz + (tz - bz) * 0.05, ax1 = bx + (tx - bx) * 0.38, az1 = bz + (tz - bz) * 0.38;
    const bx0 = nx + (ntx - nx) * 0.05, bz0 = nz + (ntz - nz) * 0.05, bx1 = nx + (ntx - nx) * 0.38, bz1 = nz + (ntz - nz) * 0.38;
    b.strut('steelDark', 0.05, ax0, ay0, az0, bx1, ay1, bz1, 4);
    b.strut('steelDark', 0.05, bx0, ay0, bz0, ax1, ay1, az1, 4);
  }
  // riser pipe
  b.cyl('pipeTeal', 0.32, 0.32, legTop, 0, 0, 0, 14);
  // tank (lathe: bowl bottom, straight band, dome top)
  const prof: [number, number][] = [
    [0.001, 0], [1.2, 0.08], [2.1, 0.45], [2.8, 1.15], [3.12, 2.1], [3.2, 3.2], [3.2, 4.3], [3.05, 5.0], [2.5, 5.7], [1.6, 6.2], [0.7, 6.5], [0.001, 6.6],
  ];
  b.lathe('whiteShell', prof, 0, legTop, 0, 56);
  b.cyl('pipeTeal', 3.25, 3.25, 0.8, 0, legTop + 2.6, 0, 56);
  b.cyl('pipeTeal', 3.25, 3.25, 0.18, 0, legTop + 4.3, 0, 56);
  b.cyl('steelDark', 3.7, 3.7, 0.16, 0, legTop - 0.05, 0, 40);
  b.cyl('steelDark', 0.05, 0.05, 1.4, 0, legTop + 6.5, 0, 8);
  b.sphere('accent', 0.28, 0, legTop + 7.9, 0);
  // ladder
  b.strut('steelDark', 0.06, 3.3, 0, 0.2, 2.6, legTop + 3.3, 0.2, 5);
  b.strut('steelDark', 0.06, 3.3, 0, -0.2, 2.6, legTop + 3.3, -0.2, 5);
  view.body.add(b.build({ ...mats, accent: view.accent }));
};
