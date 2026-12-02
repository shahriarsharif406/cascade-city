import { Bag } from '../geom';
import type { KindBuilder } from './util';

/** Hyperboloid cooling tower profile. */
function coolingProfile(h: number, rBase: number, rThroat: number, rTop: number): [number, number][] {
  const pts: [number, number][] = [];
  const n = 14;
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const throat = 0.72;
    const r = t < throat ? rBase + (rThroat - rBase) * Math.pow(t / throat, 1.35) : rThroat + (rTop - rThroat) * Math.pow((t - throat) / (1 - throat), 1.6);
    pts.push([r, t * h]);
  }
  return pts;
}

export const buildPowerPlant: KindBuilder = ({ mats, view }) => {
  const b = new Bag();
  // turbine hall + annex
  b.box('paleStone', 13, 5.6, 6.4, -1.5, 0, 2.2, 0, 0.18);
  b.box('steelDark', 13.4, 0.5, 6.8, -1.5, 5.6, 2.2, 0, 0.1);
  b.box('concreteWarm', 5.5, 3.6, 5, -8.4, 0, -2.4, 0, 0.15);
  for (let i = 0; i < 5; i++) b.box('glass', 1.6, 1.1, 0.12, -6.2 + i * 2.5, 3.0, 5.45, 0, 0.03);
  // boiler house
  b.box('concreteWarm', 5.4, 11.5, 5.4, 4.2, 0, -3.2, 0, 0.25);
  b.box('steelDark', 5.8, 0.5, 5.8, 4.2, 11.5, -3.2, 0, 0.1);
  b.pipe('steel', 0.45, 7, 4.2, 6.5, 0.6, 'z');
  // cooling towers + steam
  b.lathe('paleStone', coolingProfile(15, 3.5, 2.3, 2.7), -6.2, 0, -6.2, 56);
  b.lathe('paleStone', coolingProfile(14, 3.3, 2.2, 2.55), 3.4, 0, 7.6, 56);
  b.sphere('steam', 2.1, -6.2, 17.2, -6.2, 1.3, 0.85, 1.3);
  b.sphere('steam', 1.6, -6.0, 19.6, -6.0, 1.2, 0.8, 1.2);
  b.sphere('steam', 1.9, 3.4, 16.2, 7.6, 1.3, 0.85, 1.3);
  b.sphere('steam', 1.4, 3.7, 18.5, 7.6, 1.2, 0.8, 1.2);
  // striped chimney
  const stackR = (y: number) => 1.55 - y * 0.026;
  for (let i = 0; i < 6; i++) {
    const y = i * 4, h = 4;
    b.cyl(i % 2 ? 'stripeWhite' : 'stripeRed', stackR(y + h), stackR(y), h, 9.6, y, -6.6, 32);
  }
  b.sphere('accent', 0.55, 9.6, 24.6, -6.6);
  // fuel tanks + conveyor
  b.cyl('whiteShell', 1.7, 1.7, 3.2, 9, 0, 2.6, 28);
  b.cyl('whiteShell', 1.7, 1.7, 3.2, 9, 0, 6.2, 28);
  b.strut('steelDark', 0.2, 0.5, 0.6, -2.5, 4.2, 9.5, -3.2);
  // transformer yard
  b.box('steel', 2.2, 2.4, 1.8, -9, 0, 5.6, 0, 0.1);
  b.box('steel', 2.2, 2.4, 1.8, -9, 0, 8.2, 0, 0.1);
  for (const z of [5.6, 8.2]) for (const dx of [-0.6, 0, 0.6]) b.cyl('stripeWhite', 0.13, 0.13, 1.1, -9 + dx, 2.4, z, 10);
  view.body.add(b.build({ ...mats, accent: view.accent }));
};

export const buildSubstation: KindBuilder = ({ mats, view, newBuildingMat }) => {
  const b = new Bag();
  // fenced yard
  const f = 6.2;
  b.box('fence', 2 * f, 1.3, 0.12, 0, 0, -f, 0, 0.02);
  b.box('fence', 2 * f, 1.3, 0.12, 0, 0, f, 0, 0.02);
  b.box('fence', 0.12, 1.3, 2 * f, -f, 0, 0, 0, 0.02);
  b.box('fence', 0.12, 1.3, 2 * f, f, 0, 0, 0, 0.02);
  for (const [x, z] of [[-f, -f], [f, -f], [-f, f], [f, f]] as const) b.cyl('steelDark', 0.22, 0.22, 1.8, x, 0, z, 10);
  // control building
  const bm = newBuildingMat(0xf3ead8);
  view.litUniforms.push(bm.lit);
  const ctl = new Bag().box('b', 3.2, 2.6, 2.6, -3.7, 0.1, -3.6, 0, 0.1);
  const ctlG = ctl.build({ b: bm.material }, undefined, true, true);
  view.body.add(ctlG);
  b.box('steelDark', 3.5, 0.3, 2.9, -3.7, 2.7, -3.6, 0, 0.05);
  // three transformers with fins, bushings, conservator
  for (let i = 0; i < 3; i++) {
    const x = -3 + i * 3.3;
    b.box('steel', 2.3, 2.5, 2.0, x, 0.1, 0.8, 0, 0.12);
    b.box('steelDark', 2.5, 0.25, 2.2, x, 2.6, 0.8, 0, 0.05);
    for (let k = 0; k < 5; k++) b.box('steelDark', 0.1, 2.0, 1.5, x + 1.25 + k * 0.0, 0.3, 0.8 - 0.55 + k * 0.28, 0, 0.02);
    for (const dx of [-0.65, 0, 0.65]) b.cyl('stripeWhite', 0.14, 0.2, 1.4, x + dx, 2.85, 0.4, 12);
    b.pipe('steel', 0.4, 2.0, x, 4.5, 1.15, 'x', 16);
    b.box('accent', 0.28, 0.2, 0.2, x, 1.4, 1.84, 0, 0.02);
  }
  // portal gantries (lattice)
  for (const gz of [-1.2, 3.8]) {
    const ys = 7.2;
    for (const sx of [-6, 6]) {
      b.strut('steelDark', 0.16, sx, 0, gz - 0.35, sx, ys, gz);
      b.strut('steelDark', 0.16, sx, 0, gz + 0.35, sx, ys, gz);
      for (let k = 0; k < 4; k++) b.strut('steelDark', 0.07, sx, k * 1.8, gz - 0.35, sx, (k + 1) * 1.8, gz + 0.35, 4);
    }
    b.strut('steelDark', 0.2, -6, ys, gz, 6, ys, gz);
    b.strut('steelDark', 0.12, -6, ys - 0.8, gz, 6, ys - 0.8, gz);
    for (const x of [-4, -1.3, 1.3, 4]) b.cyl('stripeWhite', 0.1, 0.1, 1.3, x, ys - 1.4, gz, 8);
  }
  // a pylon at the corner
  const py = (px: number, pz: number) => {
    for (const [dx, dz] of [[-0.8, -0.8], [0.8, -0.8], [-0.8, 0.8], [0.8, 0.8]] as const) b.strut('steelDark', 0.1, px + dx * 1.3, 0, pz + dz * 1.3, px + dx * 0.25, 9, pz + dz * 0.25, 5);
    b.strut('steelDark', 0.1, px - 1.7, 8.2, pz, px + 1.7, 8.2, pz, 5);
    b.strut('steelDark', 0.1, px - 1.4, 6.6, pz, px + 1.4, 6.6, pz, 5);
  };
  py(5.3, -4.6);
  view.body.add(b.build({ ...mats, accent: view.accent }));
};
