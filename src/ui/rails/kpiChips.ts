/** Top-centre KPI chips derived from city + displayed frame (people served, no power/water, down, ICU). */
import { computeKpis } from '../format';
import { fmt, h, pct } from '../dom';
import { icon } from '../icons';
import type { UiContext } from '../types';

export function createKpiChips(ctx: UiContext): HTMLElement {
  const mk = (ic: string, label: string) => {
    const b = h('b', { class: 'num' }, '-');
    const el = h('div', { class: 'kpi' }, h('div', { class: 'ki', html: icon(ic, 15) }), b, h('span', null, label));
    return { el, b };
  };
  const served = mk('users', 'People served');
  const bar = h('div', { class: 'bar' }, h('i'));
  served.el.append(bar);
  const power = mk('bolt', 'Without power');
  const water = mk('drop', 'Without water');
  const down = mk('tower', 'Facilities down');
  const icu = mk('cross', 'ICU at risk');
  const root = h('div', { class: 'kpis glass', role: 'status', 'aria-label': 'Key indicators' }, served.el, power.el, water.el, down.el, icu.el);

  const shown = { power: 0, water: 0 };
  let anim = 0;
  const target = { power: 0, water: 0 };
  const tweenStep = () => {
    shown.power += (target.power - shown.power) * 0.22;
    shown.water += (target.water - shown.water) * 0.22;
    if (Math.abs(target.power - shown.power) < 1) shown.power = target.power;
    if (Math.abs(target.water - shown.water) < 1) shown.water = target.water;
    power.b.textContent = fmt(shown.power);
    water.b.textContent = fmt(shown.water);
    anim = shown.power !== target.power || shown.water !== target.water ? requestAnimationFrame(tweenStep) : 0;
  };

  ctx.bus.on('timeline:tick', ({ frame, scrubbing }) => {
    const k = computeKpis(ctx.city(), frame);
    served.b.textContent = pct(k.total ? k.served / k.total : 1);
    (bar.firstElementChild as HTMLElement).style.width = pct(k.total ? k.served / k.total : 1);
    served.el.classList.toggle('ok', k.served === k.total);
    target.power = k.noPower;
    target.water = k.noWater;
    if (scrubbing || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      shown.power = target.power;
      shown.water = target.water;
      power.b.textContent = fmt(shown.power);
      water.b.textContent = fmt(shown.water);
    } else if (!anim) anim = requestAnimationFrame(tweenStep);
    power.el.classList.toggle('warn', k.noPower > 0);
    water.el.classList.toggle('warn', k.noWater > 0);
    down.b.textContent = `${k.down}/${k.nodes}`;
    down.el.classList.toggle('warn', k.down > 0);
    icu.b.textContent = `${k.icuAtRisk}/${k.icuTotal}`;
    icu.el.classList.toggle('gold', k.icuAtRisk > 0);
  });
  return root;
}
