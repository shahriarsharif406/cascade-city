/** Council orchestration (spec: agent-planner R5): synchronous generator, deterministic messages. */
import {
  PLAN_STRATEGIES,
  STRATEGY_LABELS,
  formatTickClock,
  type AgentCouncilAPI,
  type AgentId,
  type AgentMessage,
  type AgentPayload,
  type AgentRecipient,
  type CouncilOutcome,
  type DeliberationInput,
  type EngineAPI,
  type NodeId,
  type Plan,
  type PlanVerdict,
} from '../contracts';
import { analyze } from './analyst';
import { fmt } from './common';
import { createPlanner, RED_TEAM_STRATEGY } from './planner';
import { review, type VerifiedEntry } from './reviewer';
import { verify } from './verifier';

export function createCouncil(engine: EngineAPI): AgentCouncilAPI {
  return {
    *deliberate(input: DeliberationInput): Generator<AgentMessage, CouncilOutcome, void> {
      const { city, scenario } = input;
      const tick = input.frame.tick;
      const strategies = input.strategies && input.strategies.length > 0 ? input.strategies : [...PLAN_STRATEGIES, RED_TEAM_STRATEGY];
      const all: AgentMessage[] = [];
      const make = <P extends AgentPayload>(from: AgentId, to: AgentRecipient, payload: P): AgentMessage<P> => {
        const seq = all.length;
        const m: AgentMessage<P> = { id: String(seq).padStart(4, '0'), from, to, kind: payload.kind, payload, ts: seq, tick };
        all.push(m);
        return m;
      };
      const note = (from: AgentId, text: string, refs: readonly NodeId[] = []) => make(from, 'all', { kind: 'note', text, refs });

      yield make('system', 'analyst', { kind: 'request', text: `Assess the cascade at ${formatTickClock(tick)} and propose recovery plans.` });

      const analysis = analyze(engine, input);
      yield make('analyst', 'all', { kind: 'analysis', report: analysis });
      if (analysis.critical.length > 0) {
        const top = analysis.critical.slice(0, 3);
        yield note('analyst', `Watch list by residents at risk: ${top.map((c) => `${c.nodeId} (${fmt(c.peopleAtRisk)})`).join(', ')}.`, top.map((c) => c.nodeId));
      }

      const planner = createPlanner(engine, city, scenario);
      const plans: Plan[] = [];
      for (const s of strategies) {
        const plan = planner.propose(s);
        plans.push(plan);
        yield make('planner', 'verifier', { kind: 'plan_proposal', plan });
      }
      const byStrategy = new Map(plans.map((p) => [p.strategy, p]));
      const g = byStrategy.get('greedy_people');
      const h = byStrategy.get('hospital_first');
      if (g?.claimed && h?.claimed) {
        const dp = h.claimed.personHoursLost - g.claimed.personHoursLost;
        const di = g.claimed.hospitalIcuHoursLost - h.claimed.hospitalIcuHoursLost;
        const text =
          Math.abs(dp) < 1e-9 && Math.abs(di) < 1e-9
            ? `${STRATEGY_LABELS.hospital_first} and ${STRATEGY_LABELS.greedy_people} reach identical outcomes here.`
            : `${STRATEGY_LABELS.hospital_first} trades ${fmt(Math.abs(dp))} person-h ${dp >= 0 ? 'more lost' : 'less lost'} for ${fmt(Math.abs(di))} ICU bed-h ${di >= 0 ? 'saved' : 'extra lost'} versus ${STRATEGY_LABELS.greedy_people}.`;
        yield note('planner', text, analysis.critical.slice(0, 3).map((c) => c.nodeId));
      }
      yield note('planner', `${plans.length} proposals ready after ${planner.evaluationsUsed()} simulations; sending them to the Verifier.`);

      const verdicts: Record<string, PlanVerdict> = {};
      const verified: VerifiedEntry[] = [];
      const rejected: PlanVerdict[] = [];
      for (const plan of plans) {
        const verdict = verify(engine, city, scenario, plan);
        verdicts[plan.id] = verdict;
        if (verdict.status === 'verified') verified.push({ plan, verdict });
        else rejected.push(verdict);
        yield make('verifier', 'all', { kind: 'verification', verdict });
        if (verdict.status === 'rejected') {
          const v = verdict.violations.find((x) => x.severity === 'error');
          yield note('verifier', `Rejected "${plan.title}" (${v?.rule ?? 'unknown rule'}): ${v?.message ?? 'rule violated'}. It will not be offered.`);
        }
      }
      yield note(
        'verifier',
        `Re-simulated every plan twice over ${verdicts[plans[0]?.id ?? '']?.evaluatedTicks ?? 0} ticks: ${verified.length} verified, ${rejected.length} rejected.`,
      );

      const report = review(engine, verified, rejected);
      yield make('reviewer', 'all', { kind: 'review', report });
      const first = report.rationale[1] ?? report.rationale[0];
      if (first) yield note('reviewer', first);

      const order = new Map(report.ranking.map((id, i) => [id, i]));
      const verifiedPlans = verified.map((e) => e.plan).sort((a, b) => order.get(a.id)! - order.get(b.id)!);
      return { messages: all, analysis, verifiedPlans, verdicts, rejectedPlanIds: rejected.map((r) => r.planId), review: report };
    },
  };
}
