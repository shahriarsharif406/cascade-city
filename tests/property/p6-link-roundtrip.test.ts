/**
 * P6 - Serialization round-trip (spec: .kiro/specs/cascade-engine/design.md#P6, requirement R7).
 * For any scenario s with well-formed node ids: decode(encode(s)).scenario deep-equals normalize(s).
 * Seeded by the architect as the reference pattern for every other property test.
 */
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { decodeLinkState, encodeLinkState, normalizeScenario } from '../../src/contracts';
import { arbScenario, FC_PARAMS } from '../support/arbitraries';

describe('P6 link state round-trip', () => {
  it('decode(encode(s)) === normalize(s)', () => {
    fc.assert(
      fc.property(arbScenario, fc.option(fc.nat({ max: 400 }), { nil: undefined }), (s, tick) => {
        const qs = encodeLinkState({ scenario: s, ...(tick !== undefined ? { tick } : {}) });
        const decoded = decodeLinkState(qs);
        expect(decoded.ok).toBe(true);
        if (!decoded.ok) return;
        expect(decoded.value.scenario).toEqual(normalizeScenario(s));
        expect(decoded.value.tick).toEqual(tick);
      }),
      FC_PARAMS,
    );
  });

  it('normalize is idempotent', () => {
    fc.assert(
      fc.property(arbScenario, (s) => {
        const once = normalizeScenario(s);
        expect(normalizeScenario(once)).toEqual(once);
      }),
      FC_PARAMS,
    );
  });
});
