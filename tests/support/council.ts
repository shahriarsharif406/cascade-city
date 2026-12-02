/** Memoised council runs for agent property tests (deliberation is the expensive part). OWNER: Coder A. */
import fc from 'fast-check';
import { createCouncil } from '../../src/agents';
import type { AgentMessage, CouncilOutcome, EngineAPI } from '../../src/contracts';
import { arbCityWithFailures, type CityCase } from './arbitraries';
import { engine } from './helpers';

export interface Run {
  readonly messages: readonly AgentMessage[];
  readonly outcome: CouncilOutcome;
}

export function deliberateAll(c: CityCase, eng: EngineAPI = engine): Run {
  const frame = eng.evaluateBaseline(c.city, c.scenario).frames[0]!;
  const gen = createCouncil(eng).deliberate({ city: c.city, scenario: c.scenario, frame });
  const messages: AgentMessage[] = [];
  let r = gen.next();
  while (!r.done) {
    messages.push(r.value);
    r = gen.next();
  }
  return { messages, outcome: r.value };
}

const memo = new Map<string, Run>();
export function memoRun(c: CityCase): Run {
  const key = JSON.stringify([c.scenario]);
  let r = memo.get(key);
  if (!r) {
    r = deliberateAll(c);
    if (memo.size > 100) memo.clear();
    memo.set(key, r);
  }
  return r;
}

/** Small, short cases keep each deliberation to a few tens of ms. Agent properties run fewer cases than engine ones. */
export const arbAgentCase: fc.Arbitrary<CityCase> = arbCityWithFailures(['small'], 4).map((c) => ({ city: c.city, scenario: { ...c.scenario, horizonHours: 24, planStartTick: c.scenario.planStartTick % 12 } }));

export const AGENT_PARAMS = (base: { numRuns: number }) => ({ numRuns: Math.max(25, Math.floor(base.numRuns / 5)) });
