/** Brand chip, demo-beat buttons + preset picker, legend, disclaimer chip, loading veil, title card. */
import { DISCLAIMER } from '../../contracts';
import { h } from '../dom';
import { icon } from '../icons';
import { STATE_CSS } from '../tokens';
import type { UiContext } from '../types';

const MARK = `<svg class="mark" viewBox="0 0 32 32" aria-hidden="true"><defs><linearGradient id="gm" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#1DE9B6"/><stop offset="1" stop-color="#00C2D1"/></linearGradient><linearGradient id="gc" x1="0" y1="1" x2="1" y2="0"><stop offset="0" stop-color="#FF8A3D"/><stop offset="1" stop-color="#FF5E62"/></linearGradient></defs>
<rect x="2" y="2" width="28" height="28" rx="9" fill="url(#gm)"/><path d="M8 22V13l4-2v11M13 22V9l5 2v11M19 22v-8l5-2v10" fill="#fff8e8" opacity=".95"/><circle cx="24.500" cy="8" r="3.200" fill="url(#gc)" stroke="#fff8e8" stroke-width="1.200"/></svg>`;

export const BEATS: readonly { n: 1 | 2 | 3 | 4 | 5 | 6; icon: string; title: string }[] = [
  { n: 1, icon: 'film', title: '1  City reveal: golden-hour orbit-in' },
  { n: 2, icon: 'power', title: '2  Flip the switch: focus the hero substation; press again to switch it off' },
  { n: 3, icon: 'bolt', title: '3  Cascade wave at 4x' },
  { n: 4, icon: 'council', title: '4  Agents debate: analyse, propose, verify, review' },
  { n: 5, icon: 'scale', title: '5  Compare two plans (A cyan / B coral)' },
  { n: 6, icon: 'rewind', title: '6  Cascade replay: scrub the recovery' },
];

export interface ChromeUi {
  readonly elements: readonly HTMLElement[];
  setPresets(list: readonly { id: string; title: string; blurb: string }[], active: string): void;
  hint(text: string | null): void;
  markBeat(n: number | null): void;
  hideLoading(): void;
  showTitle(): void;
}

export function createChrome(ctx: UiContext, root: HTMLElement): ChromeUi {
  const brand = h('div', { class: 'brand glass' });
  brand.innerHTML = `${MARK}<div><div class="word">CASCADE<i>//</i>CITY</div><span class="sub-tag">Infrastructure cascade simulator</span></div>`;
  const select = h('select', { 'aria-label': 'Scenario preset', onChange: (e: Event) => ctx.actions.loadPreset((e.target as HTMLSelectElement).value) });
  const beatsEl = h('div', { class: 'beats glass', role: 'toolbar', 'aria-label': 'Demo beats' });
  const btns = new Map<number, HTMLElement>();
  for (const b of BEATS) {
    const el = h('button', { class: 'beat', title: b.title, 'aria-label': b.title, onClick: () => ctx.actions.beat(b.n) });
    el.innerHTML = `${icon(b.icon, 17)}<kbd>${b.n}</kbd>`;
    btns.set(b.n, el);
    beatsEl.append(el);
  }
  beatsEl.append(h('span', { class: 'sep' }), select);
  const disclaimer = h('div', { class: 'disclaimer glass', role: 'note' }, h('span', { class: 'dot' }), DISCLAIMER);
  const legend = h('div', { class: 'legend glass', 'aria-label': 'Status legend' });
  for (const k of ['operational', 'on_backup', 'backup_low', 'down_dependency', 'failed', 'repairing']) {
    legend.append(h('span', null, h('i', { style: `--c:${STATE_CSS[k]}` }), (({ operational: 'OK', on_backup: 'Backup', backup_low: 'Low', down_dependency: 'Down', failed: 'Failed', repairing: 'Repair' }) as Record<string, string>)[k]!));
  }
  let hintEl: HTMLElement | null = null;
  const veil = h('div', { class: 'loading' }, h('div', { class: 'lw' }, `CASCADE//CITY`, h('small', null, 'Building the city...')));
  root.append(veil);
  return {
    elements: [brand, beatsEl, legend, disclaimer],
    setPresets(list, active) {
      select.replaceChildren(...list.map((p) => h('option', { value: p.id, title: p.blurb, selected: p.id === active }, p.title)));
    },
    hint(text) {
      hintEl?.remove();
      hintEl = null;
      if (text) {
        hintEl = h('div', { class: 'hint glass', role: 'status' }, text);
        beatsEl.after(hintEl);
      }
    },
    markBeat(n) {
      for (const [k, el] of btns) el.classList.toggle('on', k === n);
    },
    hideLoading() {
      veil.classList.add('gone');
      setTimeout(() => veil.remove(), 800);
    },
    showTitle() {
      const t = h('div', { class: 'title-card' }, h('h1', { html: 'CASCADE<i>//</i>CITY' }), h('p', null, 'Every city runs on hidden dependencies.'));
      root.querySelector('#ui')?.append(t);
      setTimeout(() => t.remove(), 5400);
    },
  };
}
