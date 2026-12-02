/** Two-line "people served" SVG chart with a moving tick cursor. */
import { svgEl } from '../dom';
import { TOKENS } from '../tokens';

export interface ChartSeries {
  readonly values: readonly number[];
  readonly color: string;
  readonly dashed?: boolean;
  readonly width?: number;
}

export interface Chart {
  readonly el: SVGSVGElement;
  draw(series: readonly ChartSeries[], max: number): void;
  setCursor(tick: number, n: number): void;
}

export function createChart(w = 270, hgt = 118): Chart {
  const el = svgEl('svg', { viewBox: `0 0 ${w} ${hgt}`, class: 'chart', role: 'img', 'aria-label': 'People served over time for plans A and B' }) as SVGSVGElement;
  const pad = { l: 34, r: 8, t: 8, b: 18 };
  const g = svgEl('g');
  const cursor = svgEl('line', { y1: pad.t, y2: hgt - pad.b, stroke: TOKENS.ink, 'stroke-width': 1.2, 'stroke-dasharray': '3 3', opacity: 0.55 });
  el.append(g, cursor);
  const X = (i: number, n: number) => pad.l + (i / Math.max(1, n - 1)) * (w - pad.l - pad.r);
  return {
    el,
    draw(series, max) {
      while (g.firstChild) g.firstChild.remove();
      const top = Math.max(1, max);
      const Y = (v: number) => pad.t + (1 - v / top) * (hgt - pad.t - pad.b);
      for (const f of [0, 0.5, 1]) {
        const y = Y(top * f);
        g.append(svgEl('line', { x1: pad.l, x2: w - pad.r, y1: y, y2: y, stroke: 'rgba(18,52,59,.14)' }));
        const t = svgEl('text', { x: pad.l - 5, y: y + 3.5, 'text-anchor': 'end', 'font-size': 9.5, 'font-weight': 700, fill: '#3d5f66' });
        t.textContent = top * f >= 1000 ? `${Math.round((top * f) / 1000)}k` : String(Math.round(top * f));
        g.append(t);
      }
      const n = series[0]?.values.length ?? 0;
      for (const h of [0, 12, 24, 36, 48]) {
        const i = (h * 4);
        if (i >= n) continue;
        const t = svgEl('text', { x: X(i, n), y: hgt - 4, 'text-anchor': 'middle', 'font-size': 9.5, 'font-weight': 700, fill: '#3d5f66' });
        t.textContent = `${h}h`;
        g.append(t);
      }
      series.forEach((s, k) => {
        let d = '';
        s.values.forEach((v, i) => (d += `${i === 0 ? 'M' : 'L'}${X(i, s.values.length).toFixed(1)},${Y(v).toFixed(1)}`));
        if (k < 2 && !s.dashed) {
          const area = svgEl('path', { d: `${d}L${X(s.values.length - 1, s.values.length)},${Y(0)}L${X(0, s.values.length)},${Y(0)}Z`, fill: s.color, opacity: 0.1 });
          g.append(area);
        }
        g.append(svgEl('path', { d, fill: 'none', stroke: s.color, 'stroke-width': s.width ?? 2.6, 'stroke-linejoin': 'round', 'stroke-linecap': 'round', ...(s.dashed ? { 'stroke-dasharray': '4 4', opacity: 0.6 } : {}) }));
      });
    },
    setCursor(tick, n) {
      const x = X(tick, n);
      cursor.setAttribute('x1', String(x));
      cursor.setAttribute('x2', String(x));
    },
  };
}
