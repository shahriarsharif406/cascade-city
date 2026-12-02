/** Engine entry point (spec: cascade-engine design.md). Wiring only. */
import type { EngineAPI } from '../contracts';
import { generateCity } from './generate';
import { downstreamOf, longestDependencyPath } from './graph';
import { comparePlans, evaluateBaseline, evaluatePlan } from './plans';
import { createSimulation } from './simulation';
import { validateCity } from './validate';

export { metricsFromFrames } from './metrics';
export { baselinePlan } from './plans';

export function createEngine(): EngineAPI {
  return {
    generateCity,
    validateCity,
    createSim: (city, scenario) => createSimulation(city, scenario, { snapshots: true }),
    evaluatePlan,
    evaluateBaseline,
    comparePlans,
    downstreamOf,
    longestDependencyPath,
  };
}
