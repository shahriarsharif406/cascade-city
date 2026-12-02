/** Settings drawer: quality, lighting, reduced motion, links, honest note on the deterministic agents. */
import { h } from '../dom';
import { icon } from '../icons';
import type { SettingsState, UiContext } from '../types';

export interface SettingsUi {
  readonly el: HTMLElement;
  readonly button: HTMLButtonElement;
  sync(s: SettingsState): void;
}

export function createSettingsDrawer(ctx: UiContext): SettingsUi {
  const button = h('button', { class: 'ibtn', 'aria-label': 'Settings', 'aria-expanded': 'false', title: 'Settings' }) as HTMLButtonElement;
  button.innerHTML = icon('gear', 18);
  const close = h('button', { class: 'ibtn', 'aria-label': 'Close settings' });
  close.innerHTML = icon('x', 16);
  const drawer = h('aside', { class: 'drawer glass', 'aria-label': 'Settings' });
  const toggle = () => {
    const open = drawer.classList.toggle('open');
    button.classList.toggle('on', open);
    button.setAttribute('aria-expanded', String(open));
  };
  button.addEventListener('click', toggle);
  close.addEventListener('click', toggle);

  const seg = <T extends string>(opts: readonly [T, string][], get: () => T, set: (v: T) => void) => {
    const el = h('div', { class: 'seg', role: 'group' });
    const paint = () => [...el.children].forEach((c, i) => c.classList.toggle('on', opts[i]![0] === get()));
    opts.forEach(([v, t]) => el.append(h('button', { onClick: () => { set(v); paint(); } }, t)));
    paint();
    return { el, paint };
  };
  const qual = seg([['high', 'High'], ['medium', 'Medium'], ['low', 'Low']] as const, () => ctx.settings().quality, (v) => ctx.actions.applySettings({ quality: v }));
  const light = seg([['golden_hour', 'Golden hour'], ['day', 'Midday']] as const, () => ctx.settings().lighting, (v) => ctx.actions.applySettings({ lighting: v }));
  const sw = (text: string, get: () => boolean, set: (v: boolean) => void) => {
    const input = h('input', { type: 'checkbox', role: 'switch' }) as HTMLInputElement;
    input.checked = get();
    input.addEventListener('change', () => set(input.checked));
    return { el: h('label', { class: 'switch' }, text, input), input };
  };
  const rm = sw('Reduced motion', () => ctx.settings().reducedMotion, (v) => ctx.actions.applySettings({ reducedMotion: v }));
  const links = sw('Show dependency links', () => ctx.settings().showLinks, (v) => ctx.actions.applySettings({ showLinks: v }));

  drawer.append(
    h('h3', null, 'Settings', close),
    h('div', { class: 'field' }, h('div', { class: 'lab' }, 'Graphics quality'), qual.el, h('div', { class: 'note' }, 'Medium is the default; Low drops shadows and detail for older laptops. The app also steps down automatically if the frame rate stays low.')),
    h('div', { class: 'field' }, h('div', { class: 'lab' }, 'Lighting'), light.el),
    rm.el, links.el,
    h('div', { class: 'field' }, h('div', { class: 'lab' }, 'Agents'), h('div', { class: 'note' }, 'The council is deterministic TypeScript (search + rule checks). No LLM, no API key and no network calls in this build. Developers can plug a narration-only provider into src/agents/narration.ts; it can never change a plan or a verdict.')),
    h('div', { class: 'note' }, 'Keys: Space play, arrows scrub, 1-6 demo beats, S share link, L links, H hide panels.'),
  );
  return {
    el: drawer,
    button,
    sync(s) {
      qual.paint(); light.paint();
      rm.input.checked = s.reducedMotion; links.input.checked = s.showLinks;
    },
  };
}
