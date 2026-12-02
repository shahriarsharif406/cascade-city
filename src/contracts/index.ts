/**
 * Barrel for all contracts. Import from 'src/contracts' (relative path) everywhere.
 * FROZEN after architecture hand-off: change requests go to CONTRACT_CHANGES.md.
 */
export * from './city';
export * from './time';
export * from './scenario';
export * from './sim';
export * from './plan';
export * from './agents';
export * from './engine-api';
export * from './scene-api';
export * from './bus';
export * from './rng';

/** Shown on screen at all times (small chip) and in the README. */
export const DISCLAIMER =
  'Illustrative simulation of a synthetic city. Not a prediction or an operational tool.';
export const APP_NAME = 'CASCADE//CITY';
