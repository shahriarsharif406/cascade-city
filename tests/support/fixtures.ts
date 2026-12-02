/**
 * Hand-built 8-node fixture city (OWNER: Coder A). Not size-conformant on purpose (validateCity reports BAD_COUNTS);
 * used for exact-semantics unit tests of graph, validation and the tick algorithm.
 *
 *   ppl-01 -> sub-01 -> { trf-01, wtp-01, dst-01(power), hsp-01(power) }
 *   wtp-01 -> wtr-01 -> { dst-01(water), hsp-01(water) };  trf-01 -> dst-01 / hsp-01 (road, soft)
 * Depot (0,0); sub-01 at (120,0): crew travel there is ceil(120/60) = 2 ticks (4 when the road is dark).
 */
import { defaultScenario, type CityGraph, type CityNode, type Scenario } from '../../src/contracts';

const base = { footprint: 4, population: 0, icuBeds: 0, capacity: 100, backups: [] as CityNode['backups'] };

export function fixtureCity(): CityGraph {
  const nodes: CityNode[] = [
    { ...base, id: 'ppl-01', kind: 'power_plant', name: 'Plant', position: { x: 240, z: 0 }, provides: ['power'], requires: [], repair: { ticks: 8, cost: 300, skill: 'electrical' } },
    { ...base, id: 'sub-01', kind: 'substation', name: 'Sub', position: { x: 120, z: 0 }, provides: ['power'], requires: [{ resource: 'power', anyOf: ['ppl-01'] }], repair: { ticks: 4, cost: 100, skill: 'electrical' } },
    {
      ...base, id: 'trf-01', kind: 'traffic_signals', name: 'Signals', position: { x: 60, z: 60 }, provides: ['road'],
      requires: [{ resource: 'power', anyOf: ['sub-01'] }], backups: [{ kind: 'battery', covers: 'power', capacityHours: 0.5 }], repair: { ticks: 2, cost: 20, skill: 'general' },
    },
    { ...base, id: 'wtp-01', kind: 'water_plant', name: 'Water', position: { x: 120, z: 120 }, provides: ['water'], requires: [{ resource: 'power', anyOf: ['sub-01'] }], repair: { ticks: 6, cost: 80, skill: 'water' } },
    {
      ...base, id: 'wtr-01', kind: 'water_tower', name: 'Tower', position: { x: 60, z: 120 }, provides: ['water'],
      requires: [{ resource: 'water', anyOf: ['wtp-01'] }], backups: [{ kind: 'reservoir', covers: 'water', capacityHours: 2 }], repair: { ticks: 3, cost: 40, skill: 'water' },
    },
    {
      ...base, id: 'dst-01', kind: 'district', name: 'District', position: { x: 0, z: 120 }, provides: [], population: 1000,
      requires: [{ resource: 'power', anyOf: ['sub-01'] }, { resource: 'water', anyOf: ['wtr-01'] }, { resource: 'road', anyOf: ['trf-01'] }], repair: { ticks: 2, cost: 30, skill: 'general' },
    },
    {
      ...base, id: 'hsp-01', kind: 'hospital', name: 'Hospital', position: { x: 0, z: 60 }, provides: [], icuBeds: 20,
      requires: [{ resource: 'power', anyOf: ['sub-01'] }, { resource: 'water', anyOf: ['wtr-01'] }, { resource: 'road', anyOf: ['trf-01'] }],
      backups: [{ kind: 'generator', covers: 'power', capacityHours: 1 }, { kind: 'reservoir', covers: 'water', capacityHours: 0.5 }], repair: { ticks: 4, cost: 50, skill: 'general' },
    },
  ];
  return { version: 1, seed: 0, size: 'small', extent: 300, nodes, depot: { x: 0, z: 0 }, terrain: { water: [], waterWidth: 10, parks: [], roads: [] } };
}

export function fixtureScenario(over: Partial<Scenario> = {}): Scenario {
  return {
    ...defaultScenario(1, 'small'),
    crews: [{ id: 'crew-1', skill: 'electrical' }, { id: 'crew-2', skill: 'water' }],
    resources: { budget: 1000, mobileGenerators: 1, fuelUnits: 1 },
    horizonHours: 12,
    planStartTick: 0,
    ...over,
  };
}
