/** Left rail: agent council log (paced by the controller), refs clickable. */
import { AGENT_PROFILES, formatTickClock, type AgentMessage, type NodeId } from '../../contracts';
import { clear, fmt, h } from '../dom';
import { icon } from '../icons';
import { AGENT_COLOR } from '../tokens';
import { collapsible, type UiContext } from '../types';

const INITIAL: Record<string, string> = { analyst: 'A', planner: 'P', verifier: 'V', reviewer: 'R', system: 'S', user: 'U' };

export function createAgentLog(ctx: UiContext): HTMLElement {
  const body = h('div', { class: 'rail-body', 'aria-live': 'polite' });
  const run = h('button', { class: 'btn primary sm', title: 'Analyst, Planner, Verifier and Reviewer deliberate (key 4)', onClick: () => ctx.actions.runCouncil() });
  run.innerHTML = `${icon('council', 14)} Convene`;
  const toggle = h('button', { class: 'ibtn', 'aria-label': 'Collapse agent log', 'aria-expanded': 'true' });
  toggle.innerHTML = icon('left', 16);
  const head = h('div', { class: 'rail-head' }, h('div', { class: 'rail-title' }), run, toggle);
  head.querySelector('.rail-title')!.innerHTML = `${icon('council', 16)} Agent council`;
  const rail = h('aside', { class: 'rail left glass', 'aria-label': 'Agent council log' }, head, body);
  collapsible(rail, toggle, 'left');
  toggle.addEventListener('click', () => (toggle.innerHTML = icon(rail.classList.contains('collapsed') ? 'right' : 'left', 16)));

  const empty = () => {
    clear(body);
    body.append(h('div', { class: 'empty' }, 'Four deterministic agents analyse the outage, propose recovery plans, re-simulate every plan, and rank the verified ones. No LLM, no network.'));
  };
  empty();

  const refsOf = (m: AgentMessage): NodeId[] => {
    const p = m.payload;
    if (p.kind === 'note') return [...p.refs];
    if (p.kind === 'analysis') return [...new Set([...p.report.damaged, ...p.report.critical.map((c) => c.nodeId)])].slice(0, 12);
    if (p.kind === 'plan_proposal') return [...new Set(p.plan.actions.map((a) => a.nodeId))];
    return [];
  };

  const chipsFor = (ids: readonly NodeId[]) =>
    ids.length === 0
      ? null
      : h('div', { class: 'chips' }, ...ids.slice(0, 8).map((id) => h('button', { class: 'chip', title: 'Show in the city', onClick: (e: Event) => { e.stopPropagation(); ctx.actions.focusNodes([id]); } }, id)));

  const card = (m: AgentMessage): HTMLElement => {
    const c = AGENT_COLOR[m.from] ?? AGENT_COLOR['system']!;
    const name = m.from in AGENT_PROFILES ? AGENT_PROFILES[m.from as keyof typeof AGENT_PROFILES].name : m.from === 'system' ? 'Council' : 'You';
    const el = h('div', { class: 'msg', style: `--c:${c}` });
    el.append(h('div', { class: 'mh' }, h('span', { class: 'avatar' }, INITIAL[m.from] ?? '?'), h('span', { class: 'who' }, name), h('span', { class: 'when' }, `T+${formatTickClock(m.tick)}`)));
    const b = h('div', { class: 'body' });
    const p = m.payload;
    switch (p.kind) {
      case 'request': b.textContent = p.text; break;
      case 'analysis': {
        const r = p.report;
        b.append(h('ul', null, ...r.findings.map((f) => h('li', null, f))));
        b.append(h('div', { class: 'chips' }, h('span', { class: 'rule', style: 'background:rgba(0,194,209,.25)' }, `${fmt(r.baseline.personHoursLost)} person-h lost if nothing is done`)));
        break;
      }
      case 'plan_proposal': {
        b.append(h('b', null, p.plan.title), h('div', null, p.plan.rationale));
        if (p.plan.claimed) b.append(h('div', { class: 'chips' }, h('span', { class: 'rule', style: 'background:rgba(255,201,74,.35)' }, `claims ${fmt(p.plan.claimed.personHoursLost)} person-h · ${fmt(p.plan.claimed.hospitalIcuHoursLost)} ICU bed-h`)));
        break;
      }
      case 'verification': {
        const v = p.verdict;
        if (v.status === 'verified') {
          const bd = h('span', { class: 'badge ok' });
          bd.innerHTML = `${icon('check', 14)} Verified · ${v.checkedRules.length} rules · ${v.evaluatedTicks} ticks re-simulated`;
          b.append(bd, h('div', { style: 'margin-top:4px' }, v.claimMatches ? 'Claimed metrics reproduced exactly.' : 'Simulation differs from claim; simulated numbers are used.'));
        } else {
          const bd = h('span', { class: 'badge bad' });
          bd.innerHTML = `${icon('x', 14)} Rejected`;
          b.append(bd, h('div', { class: 'chips' }, ...[...new Set(v.violations.filter((x) => x.severity === 'error').map((x) => x.rule))].map((r) => h('span', { class: 'rule' }, r))));
          const first = v.violations.find((x) => x.severity === 'error');
          if (first) b.append(h('div', { style: 'margin-top:4px' }, first.message));
        }
        b.append(h('div', { class: 'chips' }, h('span', { class: 'rule', style: 'background:rgba(18,52,59,.08)' }, v.planId.split(':')[0] ?? v.planId)));
        break;
      }
      case 'review': {
        const r = p.report;
        b.append(h('ul', null, ...r.rationale.map((x) => h('li', null, x))));
        break;
      }
      case 'note': b.textContent = p.text; break;
      case 'narration': b.append(h('i', null, p.text)); break;
    }
    el.append(b);
    const chips = chipsFor(refsOf(m));
    if (chips && p.kind !== 'verification') el.append(chips);
    const refs = refsOf(m);
    if (refs.length) {
      el.classList.add('click');
      el.addEventListener('click', () => ctx.actions.focusNodes(refs));
    }
    return el;
  };

  let typing: HTMLElement | null = null;
  const showTyping = () => {
    typing?.remove();
    typing = h('div', { class: 'typing', 'aria-hidden': 'true' }, h('i'), h('i'), h('i'));
    body.append(typing);
    body.scrollTop = body.scrollHeight;
  };

  ctx.bus.on('scenario:loaded', () => {
    empty();
    run.removeAttribute('disabled');
  });
  ctx.bus.on('agents:start', () => {
    clear(body);
    run.setAttribute('disabled', '');
    showTyping();
  });
  ctx.bus.on('agents:message', ({ message }) => {
    typing?.remove();
    body.append(card(message));
    showTyping();
    body.scrollTop = body.scrollHeight;
  });
  ctx.bus.on('agents:done', () => {
    typing?.remove();
    typing = null;
    run.removeAttribute('disabled');
    run.innerHTML = `${icon('reset', 14)} Re-run`;
    body.scrollTop = body.scrollHeight;
  });
  return rail;
}
