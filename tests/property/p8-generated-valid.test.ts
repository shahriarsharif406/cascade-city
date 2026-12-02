/**
 * P8 - Generated cities are valid (spec: .kiro/specs/cascade-engine/design.md#P8, requirements R1.1-R1.8).
 * Counts, topological order, rank invariant, redundancy (>= 40% of districts), footprints, bounds, hero hub.
 */
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { CITY_SIZE_SPEC, KIND_META, NODE_KINDS } from '../../src/contracts';
import { arbSeed, arbSize, FC_PARAMS } from '../support/arbitraries';
import { engine } from '../support/helpers';

describe('P8 generated cities are valid', () => {
  it('validateCity is empty, counts match and layout rules hold', () => {
    fc.assert(
      fc.property(arbSeed, arbSize, (seed, size) => {
        const city = engine.generateCity(seed, size);
        expect(engine.validateCity(city)).toEqual([]);
        for (const k of NODE_KINDS) expect(city.nodes.filter((n) => n.kind === k)).toHaveLength(CITY_SIZE_SPEC[size].counts[k]);
        // R1.3 ordering + rank invariant
        const rank = new Map(city.nodes.map((n) => [n.id, KIND_META[n.kind].rank]));
        for (let i = 1; i < city.nodes.length; i++) {
          const a = city.nodes[i - 1]!;
          const b = city.nodes[i]!;
          expect([rank.get(a.id)!, a.id] <= [rank.get(b.id)!, b.id] || rank.get(a.id)! < rank.get(b.id)!).toBe(true);
        }
        for (const n of city.nodes) for (const g of n.requires) for (const p of g.anyOf) expect(rank.get(p)!).toBeLessThan(rank.get(n.id)!);
        // R1.4 essentials with backups
        for (const h of city.nodes.filter((n) => n.kind === 'hospital')) {
          expect(h.backups.map((b) => b.kind).sort()).toEqual(['generator', 'reservoir']);
          expect(h.icuBeds).toBeGreaterThan(0);
        }
        for (const t of city.nodes.filter((n) => n.kind === 'telecom_tower')) expect(t.backups.map((b) => b.kind)).toEqual(['battery']);
        // R1.5 redundancy
        const districts = city.nodes.filter((n) => n.kind === 'district');
        const redundant = districts.filter((d) => d.requires.find((g) => g.resource === 'power')!.anyOf.length >= 2);
        expect(redundant.length / districts.length).toBeGreaterThanOrEqual(0.4);
        // R1.7 bounds + non-overlap (including the depot)
        const discs = [...city.nodes.map((n) => ({ ...n.position, r: n.footprint })), { ...city.depot, r: 0 }];
        for (const d of discs) {
          expect(Math.abs(d.x) + d.r).toBeLessThanOrEqual(city.extent);
          expect(Math.abs(d.z) + d.r).toBeLessThanOrEqual(city.extent);
        }
        for (let i = 0; i < discs.length; i++) for (let j = i + 1; j < discs.length; j++) expect(Math.hypot(discs[i]!.x - discs[j]!.x, discs[i]!.z - discs[j]!.z)).toBeGreaterThan(discs[i]!.r + discs[j]!.r);
        // R1.8 terrain exists
        expect(city.terrain.water.length).toBeGreaterThan(1);
        expect(city.terrain.roads.length).toBeGreaterThan(0);
        expect(city.terrain.parks.length).toBeGreaterThan(0);
      }),
      FC_PARAMS,
    );
  });

  it('every city contains a hero substation (>= 3 telecom towers, a pump, a single-fed hospital)', () => {
    fc.assert(
      fc.property(arbSeed, arbSize, (seed, size) => {
        const city = engine.generateCity(seed, size);
        const need = Math.min(3, CITY_SIZE_SPEC[size].counts.telecom_tower);
        const feeds = (subId: string, kind: string) => city.nodes.filter((n) => n.kind === kind && n.requires.some((g) => g.resource === 'power' && g.anyOf.length === 1 && g.anyOf[0] === subId));
        const hero = city.nodes.filter((n) => n.kind === 'substation').find((s) => feeds(s.id, 'telecom_tower').length >= need && feeds(s.id, 'pump_station').length >= 1 && feeds(s.id, 'hospital').length >= 1);
        expect(hero).toBeDefined();
      }),
      FC_PARAMS,
    );
  });
});
