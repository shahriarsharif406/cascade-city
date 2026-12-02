/** Engine task 3: generator spot checks (the exhaustive checks are P8 and P3a). */
import { describe, expect, it } from 'vitest';
import { CITY_SIZE_SPEC, KIND_META } from '../../src/contracts';
import { engine } from '../support/helpers';

describe('generateCity', () => {
  it('is deterministic, seed-sensitive and uses unique names within a kind', () => {
    const a = engine.generateCity(5, 'medium');
    expect(engine.generateCity(5, 'medium')).toEqual(a);
    expect(engine.generateCity(6, 'medium')).not.toEqual(a);
    for (const kind of Object.keys(KIND_META)) {
      const names = a.nodes.filter((n) => n.kind === kind).map((n) => n.name);
      expect(new Set(names).size).toBe(names.length);
    }
  });
  it('produces the contract node counts and a JSON-safe graph for every size', () => {
    for (const size of ['small', 'medium', 'large'] as const) {
      const c = engine.generateCity(1, size);
      expect(c.nodes).toHaveLength(Object.values(CITY_SIZE_SPEC[size].counts).reduce((x, y) => x + y, 0));
      expect(JSON.parse(JSON.stringify(c))).toEqual(c);
    }
  });
  it('repair specs are positive and skills follow KIND_META', () => {
    for (const n of engine.generateCity(3, 'large').nodes) {
      expect(n.repair.ticks).toBeGreaterThanOrEqual(1);
      expect(n.repair.cost).toBeGreaterThanOrEqual(1);
      expect(n.repair.skill).toBe(KIND_META[n.kind].defaultSkill);
    }
  });
});
