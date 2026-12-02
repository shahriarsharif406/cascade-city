/** Engine task 1: graph indexes on the hand-built fixture (spec: cascade-engine R2, P7). */
import { describe, expect, it } from 'vitest';
import { engine } from '../support/helpers';
import { fixtureCity } from '../support/fixtures';

describe('graph', () => {
  const city = fixtureCity();
  it('downstreamOf follows hard edges only, includes the node itself, sorted by id', () => {
    expect(engine.downstreamOf(city, 'sub-01')).toEqual(['dst-01', 'hsp-01', 'sub-01', 'trf-01', 'wtp-01', 'wtr-01']);
    expect(engine.downstreamOf(city, 'wtp-01')).toEqual(['dst-01', 'hsp-01', 'wtp-01', 'wtr-01']);
    // traffic signals provide only the SOFT road resource: dependants are not downstream
    expect(engine.downstreamOf(city, 'trf-01')).toEqual(['trf-01']);
    expect(engine.downstreamOf(city, 'dst-01')).toEqual(['dst-01']);
    expect(engine.downstreamOf(city, 'nope-99')).toEqual([]);
  });
  it('longestDependencyPath counts edges of the longest hard chain', () => {
    // ppl-01 -> sub-01 -> wtp-01 -> wtr-01 -> dst-01
    expect(engine.longestDependencyPath(city)).toBe(4);
  });
  it('generated cities never exceed MAX_KIND_RANK', () => {
    for (const size of ['small', 'medium', 'large'] as const) expect(engine.longestDependencyPath(engine.generateCity(7, size))).toBeLessThanOrEqual(5);
  });
});
