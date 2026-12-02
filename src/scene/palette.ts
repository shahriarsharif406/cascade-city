/** Scene colour tokens (mirrors design-style.md / src/ui/tokens.ts). Golden-hour, vivid, never navy. */
import { Color } from 'three';
import type { NodeVisualState } from '../contracts';

export const HEX = {
  cyan: 0x00c2d1,
  turquoise: 0x1de9b6,
  gold: 0xffc94a,
  orange: 0xff8a3d,
  coral: 0xff5e62,
  coralSoft: 0xe6808a,
  skyTop: 0x4fc3f7,
  skyHorizon: 0xffd59e,
  sun: 0xffc27a,
  grass: 0x9ccf5b,
  grassDeep: 0x6fb85a,
  sand: 0xeed7a3,
  cream: 0xf6ead2,
  white: 0xfbf6ec,
} as const;

export const STATE_HEX: Readonly<Record<NodeVisualState, number>> = {
  operational: HEX.turquoise,
  on_backup: HEX.gold,
  backup_low: HEX.orange,
  down_dependency: HEX.coralSoft,
  failed: HEX.coral,
  repairing: HEX.cyan,
};

export const RESOURCE_HEX = { power: 0xffc94a, water: 0x00c2d1, telecom: 0x1de9b6, road: 0xffffff } as const;

const cache = new Map<number, Color>();
/** Shared read-only Color for a hex value (do not mutate). */
export function colorOf(hex: number): Color {
  let c = cache.get(hex);
  if (!c) {
    c = new Color(hex);
    cache.set(hex, c);
  }
  return c;
}

export function smoothstep(a: number, b: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}
export function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}
export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}
export function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}
export function easeOutCubic(t: number): number {
  return 1 - Math.pow(1 - t, 3);
}
