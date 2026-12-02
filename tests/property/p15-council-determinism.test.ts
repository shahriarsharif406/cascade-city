/**
 * P15 - Council determinism (spec: .kiro/specs/agent-planner/design.md#P15, requirement R5.2).
 * Two deliberations on equal inputs yield deep-equal message arrays (ids, ts, payloads) and outcomes.
 */
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { arbAgentCase, AGENT_PARAMS, deliberateAll, memoRun } from '../support/council';
import { FC_PARAMS } from '../support/arbitraries';

describe('P15 council determinism', () => {
  it('two deliberations are identical, with sequential ids and ts', () => {
    fc.assert(
      fc.property(arbAgentCase, (c) => {
        const a = memoRun(c);
        const b = deliberateAll(c);
        expect(b.messages).toEqual(a.messages);
        expect(b.outcome).toEqual(a.outcome);
        a.messages.forEach((m, i) => {
          expect(m.id).toBe(String(i).padStart(4, '0'));
          expect(m.ts).toBe(i);
        });
      }),
      { ...FC_PARAMS, ...AGENT_PARAMS(FC_PARAMS) },
    );
  });
});
