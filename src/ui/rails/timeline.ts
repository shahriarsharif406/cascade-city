/** Bottom strip: play/pause, speed, scrubber with event marks, clock, timeline source, share link. */
import { TICKS_PER_HOUR, formatTickClock, type PlaybackSpeed, type SimEventKind, type TickFrame } from '../../contracts';
import { clear, h } from '../dom';
import { icon } from '../icons';
import { TOKENS } from '../tokens';
import type { UiContext } from '../types';

const MARK: Partial<Record<SimEventKind, string>> = {
  failure: TOKENS.coral, backup_exhausted: TOKENS.orange, repair_completed: TOKENS.turquoise, restored: TOKENS.cyan,
};

export interface TimelineUi {
  readonly el: HTMLElement;
  setSource(label: string, kind: 'baseline' | 'a' | 'b' | 'plan'): void;
}

export function createTimeline(ctx: UiContext): TimelineUi {
  const play = h('button', { class: 'play', 'aria-label': 'Play', title: 'Play / pause (Space)', onClick: () => ctx.actions.togglePlay() });
  const speeds = h('div', { class: 'speeds', role: 'group', 'aria-label': 'Playback speed' });
  const sp: Record<number, HTMLButtonElement> = {};
  for (const s of [1, 2, 4, 8] as PlaybackSpeed[]) {
    const b = h('button', { onClick: () => ctx.actions.setSpeed(s), 'aria-label': `${s} times speed` }, `${s}x`);
    sp[s] = b;
    speeds.append(b);
  }
  const range = h('input', { type: 'range', min: 0, max: 192, value: 0, step: 1, 'aria-label': 'Simulation time scrubber', title: 'Drag to replay the cascade (arrow keys)' });
  const marks = h('div', { class: 'marks' });
  const ticks = h('div', { class: 'ticks' });
  const clock = h('div', { class: 'clock num' }, '00:00');
  const src = h('div', { class: 'src' }, 'Baseline');
  const share = h('button', { class: 'ibtn', 'aria-label': 'Copy share link', title: 'Copy share link (S)', onClick: () => void ctx.actions.copyLink() });
  share.innerHTML = icon('link', 17);
  const el = h('div', { class: 'timeline glass', role: 'region', 'aria-label': 'Timeline' },
    h('div', { class: 'tl-left' }, play, speeds),
    h('div', { class: 'scrub' }, marks, range, ticks),
    h('div', { class: 'tl-right' }, h('div', { style: 'display:flex;gap:6px;align-items:center' }, share, clock), src),
  );
  let max = 192;

  const paint = () => range.style.setProperty('--p', `${(Number(range.value) / Math.max(1, max)) * 100}%`);
  range.addEventListener('input', () => {
    ctx.actions.seek(Number(range.value), true);
    paint();
  });
  range.addEventListener('change', () => ctx.actions.seek(Number(range.value), false));

  const buildMarks = (frames: readonly TickFrame[]) => {
    clear(marks);
    clear(ticks);
    max = Math.max(1, frames.length - 1);
    range.max = String(max);
    const seen = new Set<string>();
    for (const f of frames) {
      for (const e of f.events) {
        const c = MARK[e.kind];
        if (!c) continue;
        const key = `${f.tick}:${e.kind}`;
        if (seen.has(key)) continue;
        seen.add(key);
        marks.append(h('i', { style: `left:${(f.tick / max) * 100}%;--c:${c}` }));
      }
    }
    const hrs = max / TICKS_PER_HOUR;
    for (const t of [0, 0.25, 0.5, 0.75, 1]) ticks.append(h('span', null, `${Math.round(hrs * t)}h`));
  };

  ctx.bus.on('timeline:ready', ({ frames }) => {
    buildMarks(frames);
    range.value = String(Math.min(ctx.tick(), max));
    paint();
  });
  ctx.bus.on('timeline:tick', ({ tick }) => {
    range.value = String(tick);
    clock.textContent = formatTickClock(tick);
    paint();
  });
  ctx.bus.on('playback:set', ({ playing, speed }) => {
    play.innerHTML = icon(playing ? 'pause' : 'play', 18);
    play.setAttribute('aria-label', playing ? 'Pause' : 'Play');
    for (const k of Object.keys(sp)) sp[Number(k)]!.classList.toggle('on', Number(k) === speed);
  });
  play.innerHTML = icon('play', 18);
  sp[2]!.classList.add('on');
  return {
    el,
    setSource(label, kind) {
      src.textContent = label;
      src.className = `src ${kind === 'baseline' ? '' : kind}`;
    },
  };
}
