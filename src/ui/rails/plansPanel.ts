/** Right rail: verified plans (with badges), rejected plans collapsed with rule ids, compare view. */
import {
  METRIC_LABELS, STRATEGY_LABELS, type AgentMessage, type CouncilOutcome, type Plan, type PlanComparison, type PlanEvaluation, type PlanStrategyId, type PlanVerdict, type ScalarMetricKey,
} from '../../contracts';
import { clear, fmt, h } from '../dom';
import { icon } from '../icons';
import { TOKENS } from '../tokens';
import { collapsible, type Showing, type UiContext } from '../types';
import { createChart } from './chart';

const label = (p: Plan): string => STRATEGY_LABELS[p.strategy as PlanStrategyId] ?? p.title;
const KEY_ROWS: ScalarMetricKey[] = ['personHoursLost', 'hospitalIcuHoursLost', 'outageHours', 'cascadeDepth', 'nodesDownPeak', 'backupsExhausted', 'costSpent'];

export interface RightRail {
  readonly el: HTMLElement;
  setShowing(s: Showing): void;
  openTab(t: 'plans' | 'compare'): void;
  setSlots(a: string | null, b: string | null): void;
}

export function createRightRail(ctx: UiContext): RightRail {
  let outcome: CouncilOutcome | null = null;
  const proposals = new Map<string, Plan>();
  let selected: string | null = null;
  let slotA: string | null = null;
  let slotB: string | null = null;
  let cmp: { a: PlanEvaluation; b: PlanEvaluation; comparison: PlanComparison } | null = null;
  let showing: Showing = 'a';
  let tab: 'plans' | 'compare' = 'plans';
  const expanded = new Set<string>();

  const body = h('div', { class: 'rail-body' });
  const tPlans = h('button', { class: 'tab on', onClick: () => openTab('plans') }, 'Plans');
  const tCmp = h('button', { class: 'tab', disabled: true, onClick: () => openTab('compare') }, 'Compare');
  const toggle = h('button', { class: 'ibtn', 'aria-label': 'Collapse plans panel', 'aria-expanded': 'true' });
  toggle.innerHTML = icon('right', 16);
  const rail = h('aside', { class: 'rail right glass', 'aria-label': 'Recovery plans' }, h('div', { class: 'rail-head' }, h('div', { class: 'rail-tabs' }, tPlans, tCmp), toggle), body);
  collapsible(rail, toggle, 'right');
  toggle.addEventListener('click', () => (toggle.innerHTML = icon(rail.classList.contains('collapsed') ? 'left' : 'right', 16)));

  function openTab(t: 'plans' | 'compare'): void {
    tab = t;
    tPlans.classList.toggle('on', t === 'plans');
    tCmp.classList.toggle('on', t === 'compare');
    rail.classList.remove('collapsed');
    render();
  }

  function metricBlock(v: PlanVerdict, base: { personHoursLost: number } | null): HTMLElement {
    const m = v.simulated;
    const delta = base && base.personHoursLost > 0 ? (m.personHoursLost - base.personHoursLost) / base.personHoursLost : null;
    const em = (d: number | null) => (d === null || Math.abs(d) < 0.005 ? null : h('em', { class: d > 0 ? 'bad' : '' }, `${d > 0 ? '+' : ''}${Math.round(d * 100)}%`));
    return h('div', { class: 'mrow' },
      h('div', { class: 'm' }, h('b', null, fmt(m.personHoursLost), em(delta)), h('span', null, 'person-h lost')),
      h('div', { class: 'm' }, h('b', null, fmt(m.hospitalIcuHoursLost)), h('span', null, 'ICU bed-h lost')),
      h('div', { class: 'm' }, h('b', null, m.fullRestoreHours === null ? 'n/a' : `${fmt(m.fullRestoreHours, 1)} h`), h('span', null, 'full restore')),
    );
  }

  function planCard(p: Plan, v: PlanVerdict, rank: number | null): HTMLElement {
    const o = outcome!;
    const rec = o.review.recommendedPlanId === p.id;
    const par = o.review.paretoFront.includes(p.id);
    const head = h('div', { class: 'ph' }, rank !== null ? h('span', { class: 'rank' }, rank) : null, h('div', { class: 'pt' }, label(p)), rec ? h('span', { class: 'tag' }, 'Recommended') : par ? h('span', { class: 'tag p' }, 'Pareto') : null);
    const badge = h('span', { class: v.status === 'verified' ? 'badge ok' : 'badge bad' });
    if (v.status === 'verified') {
      badge.innerHTML = `${icon('check', 14)} Verified · ${v.checkedRules.length} rules · ${v.evaluatedTicks} ticks`;
      badge.title = `Re-simulated from scratch over ${v.evaluatedTicks} ticks and checked against ${v.checkedRules.length} rules (R1-R12).`;
    } else badge.innerHTML = `${icon('x', 14)} Rejected`;
    // Compact by default: only the recommended / selected / compared plan shows its rationale; click the title to expand.
    const open = rec || selected === p.id || slotA === p.id || slotB === p.id || expanded.has(p.id) || v.status !== 'verified';
    const el = h('div', { class: `plan${selected === p.id ? ' sel' : ''}${open ? ' open' : ''}`, 'data-plan': p.id }, head, h('div', { class: 'rat' }, p.rationale), badge);
    head.setAttribute('role', 'button');
    head.setAttribute('tabindex', '0');
    head.setAttribute('aria-expanded', String(open));
    head.title = open ? 'Collapse details' : 'Show details';
    const flip = () => { if (expanded.has(p.id)) expanded.delete(p.id); else expanded.add(p.id); el.classList.toggle('open'); head.setAttribute('aria-expanded', String(el.classList.contains('open'))); };
    head.addEventListener('click', flip);
    head.addEventListener('keydown', (e) => { if ((e as KeyboardEvent).key === 'Enter') flip(); });
    if (v.status === 'verified') {
      el.append(metricBlock(v, o.analysis.baseline));
      const bShow = h('button', { class: 'btn sm', onClick: () => ctx.actions.selectPlan(selected === p.id ? null : p.id) });
      bShow.innerHTML = `${icon('eye', 13)} ${selected === p.id ? 'Hide' : 'Show'}`;
      const bA = h('button', { class: `btn sm a${slotA === p.id ? ' on' : ''}`, title: 'Set as plan A (cyan)', onClick: () => ctx.actions.setCompare('a', slotA === p.id ? null : p.id) }, 'A');
      const bB = h('button', { class: `btn sm b${slotB === p.id ? ' on' : ''}`, title: 'Set as plan B (coral)', onClick: () => ctx.actions.setCompare('b', slotB === p.id ? null : p.id) }, 'B');
      el.append(h('div', { class: 'pbtns' }, bShow, bA, bB));
    } else {
      const errs = [...new Set(v.violations.filter((x) => x.severity === 'error').map((x) => x.rule))];
      el.append(h('div', { class: 'chips' }, ...errs.map((r) => h('span', { class: 'rule' }, r))));
      const first = v.violations.find((x) => x.severity === 'error');
      if (first) el.append(h('div', { class: 'rat' }, first.message));
    }
    return el;
  }

  function renderPlans(): void {
    if (!outcome) {
      body.append(h('div', { class: 'empty' }, 'Verified plans appear here after the council deliberates (key 4). Every plan is re-simulated from scratch before you can pick it.'));
      return;
    }
    const o = outcome;
    body.append(h('div', { class: 'empty', style: 'font-weight:700' }, `${o.verifiedPlans.length} verified plan${o.verifiedPlans.length === 1 ? '' : 's'} · ranked by the Reviewer`));
    o.verifiedPlans.forEach((p, i) => body.append(planCard(p, o.verdicts[p.id]!, i + 1)));
    const rej = o.rejectedPlanIds.map((id) => ({ id, plan: proposals.get(id), v: o.verdicts[id] })).filter((x): x is { id: string; plan: Plan; v: PlanVerdict } => !!x.plan && !!x.v);
    if (rej.length) {
      const d = h('details', { class: 'rejected' }, h('summary', null, `Rejected (${rej.length}) - never offered as options`));
      for (const r of rej) d.append(planCard(r.plan, r.v, null));
      body.append(d);
    }
  }

  function renderCompare(): void {
    const o = outcome;
    if (!o || !cmp) {
      body.append(h('div', { class: 'empty' }, 'Pick plan A and plan B in the Plans tab to compare crew routes, people served and trade-offs.'));
      return;
    }
    const pick = (slot: 'a' | 'b', color: string, current: string | null) => {
      const s = h('select', { style: `--c:${color}`, 'aria-label': `Plan ${slot.toUpperCase()}` });
      for (const p of o.verifiedPlans) s.append(h('option', { value: p.id, selected: p.id === current }, `${slot.toUpperCase()}: ${label(p)}`));
      s.addEventListener('change', () => ctx.actions.setCompare(slot, s.value));
      return s;
    };
    body.append(h('div', { class: 'cmp-head' }, pick('a', TOKENS.cyan, slotA), h('span', { class: 'vs' }, 'vs'), pick('b', TOKENS.coral, slotB)));
    const chart = createChart();
    const n = cmp.a.metrics.peopleServedOverTime.length;
    const max = cmp.a.metrics.totalPopulation;
    chart.draw([
      { values: o.analysis.baseline.peopleServedOverTime, color: TOKENS.ink, dashed: true, width: 1.6 },
      { values: cmp.a.metrics.peopleServedOverTime, color: TOKENS.cyan },
      { values: cmp.b.metrics.peopleServedOverTime, color: TOKENS.coral },
    ], max);
    chart.setCursor(ctx.tick(), n);
    chartRef = { chart, n };
    body.append(
      h('div', { class: 'legend-l' }, h('span', null, h('i', { style: `background:${TOKENS.cyan}` }), 'A people served'), h('span', null, h('i', { style: `background:${TOKENS.coral}` }), 'B'), h('span', null, h('i', { style: 'background:rgba(18,52,59,.5)' }), 'No action')),
      chart.el as unknown as HTMLElement,
    );
    const seg = h('div', { class: 'seg', role: 'group', 'aria-label': 'Which timeline the city shows' });
    for (const [k, t, cls] of [['baseline', 'Baseline', ''], ['a', 'Plan A', 'a'], ['b', 'Plan B', 'b']] as const) {
      seg.append(h('button', { class: `${cls}${showing === k ? ' on' : ''}`, onClick: () => ctx.actions.setShowing(k) }, t));
    }
    body.append(h('div', { style: 'display:flex;align-items:center;gap:8px' }, h('span', { class: 'lab', style: 'font-weight:800;font-size:10.5px;text-transform:uppercase;letter-spacing:.06em;color:var(--cc-ink-soft)' }, 'City shows'), seg));
    const tbl = h('table', { class: 'delta' }, h('tr', null, h('th', null, 'Metric'), h('th', null, 'A'), h('th', null, 'B'), h('th', null, 'B - A')));
    for (const d of cmp.comparison.deltas) {
      if (!KEY_ROWS.includes(d.key)) continue;
      const meta = METRIC_LABELS[d.key];
      const f = (v: number) => fmt(v, d.key === 'cascadeDepth' || d.key === 'nodesDownPeak' || d.key === 'backupsExhausted' ? 0 : 0);
      const key = d.key === 'personHoursLost' || d.key === 'hospitalIcuHoursLost';
      const tr = h('tr', { class: key ? 'key' : '' },
        h('td', { title: meta.unit }, meta.label),
        h('td', { class: d.better === 'a' ? 'win' : '', style: '--w:rgba(0,194,209,.3)' }, f(d.a)),
        h('td', { class: d.better === 'b' ? 'win' : '', style: '--w:rgba(255,94,98,.28)' }, f(d.b)),
        h('td', null, `${d.delta > 0 ? '+' : ''}${f(d.delta)}`),
      );
      tbl.append(tr);
    }
    body.append(tbl);
    const note = cmp.comparison.aDominates ? 'A is at least as good on every metric.' : cmp.comparison.bDominates ? 'B is at least as good on every metric.' : 'Neither plan dominates: this is a genuine trade-off.';
    body.append(h('div', { class: 'empty', style: 'font-weight:700' }, note));
  }

  let chartRef: { chart: ReturnType<typeof createChart>; n: number } | null = null;

  function render(): void {
    clear(body);
    chartRef = null;
    tCmp.toggleAttribute('disabled', !cmp);
    if (tab === 'compare' && !cmp) tab = 'plans';
    if (tab === 'plans') renderPlans();
    else renderCompare();
  }
  render();

  ctx.bus.on('scenario:loaded', () => {
    outcome = null; proposals.clear(); selected = null; slotA = null; slotB = null; cmp = null; tab = 'plans';
    tPlans.classList.add('on'); tCmp.classList.remove('on');
    render();
  });
  ctx.bus.on('agents:message', ({ message }: { message: AgentMessage }) => {
    if (message.payload.kind === 'plan_proposal') proposals.set(message.payload.plan.id, message.payload.plan);
  });
  ctx.bus.on('agents:done', ({ outcome: o }) => {
    outcome = o;
    tab = 'plans';
    render();
  });
  ctx.bus.on('plan:select', ({ planId }) => {
    selected = planId;
    if (tab === 'plans') render();
  });
  ctx.bus.on('plan:compare', (p) => {
    if (p.a === null) {
      cmp = null; slotA = null; slotB = null;
      if (tab === 'compare') tab = 'plans';
    } else {
      cmp = { a: p.a, b: p.b, comparison: p.comparison };
      slotA = p.a.planId; slotB = p.b.planId;
      tab = 'compare';
      tPlans.classList.remove('on'); tCmp.classList.add('on');
      rail.classList.remove('collapsed');
    }
    render();
  });
  ctx.bus.on('timeline:tick', ({ tick }) => chartRef?.chart.setCursor(tick, chartRef.n));
  return {
    el: rail,
    setShowing(s) {
      showing = s === 'baseline' ? 'baseline' : s;
      if (tab === 'compare') render();
    },
    openTab,
    setSlots(a, b) {
      slotA = a;
      slotB = b;
      if (tab === 'plans') render();
    },
  };
}
