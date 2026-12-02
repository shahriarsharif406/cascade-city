/** Floating node chip anchored to a node (projectNode): status, backup, dependencies, switch toggle. */
import { KIND_META, visualStateOf, type NodeId } from '../../contracts';
import { fmt, h } from '../dom';
import { icon } from '../icons';
import { STATE_CSS, STATE_LABEL } from '../tokens';
import type { UiContext } from '../types';

export interface NodeChipUi {
  readonly layer: HTMLElement;
  open(id: NodeId | null): void;
  hover(id: NodeId | null): void;
  current(): NodeId | null;
}

export function createNodeChip(ctx: UiContext, project: (id: NodeId) => { x: number; y: number } | null, host: HTMLElement): NodeChipUi {
  const layer = h('div', { class: 'chip-layer', style: 'position:absolute;inset:0;pointer-events:none' });
  let chip: HTMLElement | null = null;
  let hov: HTMLElement | null = null;
  let id: NodeId | null = null;
  let hoverId: NodeId | null = null;
  let raf = 0;

  const place = (el: HTMLElement, nid: NodeId, dx = 0) => {
    const p = project(nid);
    if (!p) {
      el.style.visibility = 'hidden';
      return;
    }
    el.style.visibility = 'visible';
    const w = host.clientWidth, ht = host.clientHeight;
    const cw = el.offsetWidth || 244, chh = el.offsetHeight || 140;
    let x = p.x + dx;
    if (x + cw + 30 > w) x = p.x - cw - 40 - dx; // flip to the left side
    const y = Math.min(ht - chh / 2 - 130, Math.max(chh / 2 + 70, p.y));
    el.style.left = `${x}px`;
    el.style.top = `${y}px`;
  };

  const build = (nid: NodeId): HTMLElement => {
    const node = ctx.city().nodes.find((n) => n.id === nid)!;
    const frame = ctx.frames()[ctx.tick()];
    const nf = frame?.nodes[nid];
    const vs = nf ? visualStateOf(nf) : 'operational';
    const isOff = ctx.scenario().initialFailures.includes(nid);
    const el = h('div', { class: 'nodechip glass', role: 'dialog', 'aria-label': `${node.name} details`, style: 'pointer-events:auto' });
    const x = h('button', { class: 'ibtn x', 'aria-label': 'Close', onClick: () => ctx.actions.selectNode(null) });
    x.innerHTML = icon('x', 14);
    el.append(x, h('h4', null, node.name), h('div', { class: 'sub' }, `${nid} · ${KIND_META[node.kind].label}`));
    el.append(h('span', { class: 'pill', style: `--c:${STATE_CSS[vs]}` }, h('i'), STATE_LABEL[vs]!));
    const deps = h('div', { class: 'deps' });
    if (node.kind === 'district') deps.append(h('div', null, h('b', null, fmt(node.population)), ' residents'));
    if (node.kind === 'hospital') deps.append(h('div', null, h('b', null, fmt(node.icuBeds)), ' ICU beds'));
    if (nf && nf.backupFraction !== null) {
      const hrs = node.backups[0] ? nf.backupFraction * node.backups[0].capacityHours : 0;
      deps.append(h('div', null, 'Backup ', h('b', null, `${Math.round(nf.backupFraction * 100)}%`), ` (~${fmt(hrs, 1)} h left)`));
    }
    if (nf && nf.repairProgress !== null) deps.append(h('div', null, 'Repair ', h('b', null, `${Math.round(nf.repairProgress * 100)}%`)));
    for (const g of node.requires.filter((r) => r.resource !== 'road').slice(0, 3)) deps.append(h('div', null, `${g.resource} <- `, h('b', null, g.anyOf.join(' | '))));
    el.append(deps);
    const toggle = h('button', { class: `btn ${isOff ? 'primary' : 'danger'}`, onClick: () => ctx.actions.toggleNode(nid), title: isOff ? 'Remove the failure and re-simulate' : 'Fail this node at T+00:00 and watch the cascade' });
    toggle.innerHTML = `${icon('power', 14)} ${isOff ? 'Restore' : 'Switch off'}`;
    const focus = h('button', { class: 'btn', onClick: () => ctx.actions.focusNodes([nid]) });
    focus.innerHTML = `${icon('focus', 14)} Focus`;
    el.append(h('div', { class: 'row' }, toggle, focus));
    return el;
  };

  const loop = () => {
    if (chip && id) place(chip, id, 18);
    if (hov && hoverId) place(hov, hoverId, 16);
    raf = chip || hov ? requestAnimationFrame(loop) : 0;
  };
  const ensureLoop = () => {
    if (!raf && (chip || hov)) raf = requestAnimationFrame(loop);
  };
  const rebuild = () => {
    chip?.remove();
    chip = null;
    if (id) {
      chip = build(id);
      layer.append(chip);
      place(chip, id, 18);
      ensureLoop();
    }
  };
  let lastStatus = '';
  setInterval(() => {
    if (!id) return;
    const nf = ctx.frames()[ctx.tick()]?.nodes[id];
    const key = nf ? `${nf.status}|${nf.backupFraction?.toFixed(2)}|${nf.repairProgress?.toFixed(1)}|${ctx.scenario().initialFailures.includes(id)}` : '';
    if (key !== lastStatus) {
      lastStatus = key;
      rebuild();
    }
  }, 400);

  return {
    layer,
    open(nid) {
      id = nid;
      lastStatus = '';
      rebuild();
    },
    hover(nid) {
      hoverId = nid;
      hov?.remove();
      hov = null;
      if (nid && nid !== id) {
        const node = ctx.city().nodes.find((n) => n.id === nid);
        if (node) {
          hov = h('div', { class: 'nodechip hov glass' }, `${node.name}`);
          layer.append(hov);
          place(hov, nid, 16);
          ensureLoop();
        }
      }
    },
    current: () => id,
  };
}
