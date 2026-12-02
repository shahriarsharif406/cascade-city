/**
 * App controller - OWNER: Coder B. The only wiring point between engine, agents, scene and DOM rails.
 * State machine: idle -> cascading -> deliberating -> comparing (implicit in the flags below).
 */
import {
  STRATEGY_LABELS, createBus, decodeLinkState, defaultScenario, encodeLinkState, normalizeScenario,
  type AgentCouncilAPI, type AgentMessage, type AppBus, type CityGraph, type CouncilOutcome, type EngineAPI, type LinkState, type NodeId, type Plan, type PlaybackSpeed,
  type PlanEvaluation, type PlanStrategyId, type Scenario, type ScenarioPreset, type TickFrame,
} from '../contracts';
import { PRESETS } from '../scenarios';
import type { Scene3D } from '../scene';
import type { Quality } from '../scene/quality';
import { h } from './dom';
import { pickHeroSubstation } from './format';
import { createAgentLog } from './rails/agentLog';
import { createChrome } from './rails/chrome';
import { createKpiChips } from './rails/kpiChips';
import { createNodeChip } from './rails/nodeChip';
import { createRightRail } from './rails/plansPanel';
import { createSettingsDrawer } from './rails/settingsDrawer';
import { createTimeline } from './rails/timeline';
import { icon } from './icons';
import { loadSettings, saveSettings } from './settings';
import type { Actions, SettingsState, Showing, UiContext } from './types';

export interface ControllerDeps {
  readonly root: HTMLElement;
  readonly engine: EngineAPI;
  readonly council: AgentCouncilAPI;
  readonly scene: Scene3D;
}

const TICKS_PER_SEC = 3;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

export function startApp(deps: ControllerDeps): AppBus {
  const { root, engine, council, scene } = deps;
  const bus = createBus();
  const stage = root.querySelector<HTMLElement>('#stage')!;
  const params = new URLSearchParams(window.location.search);

  // ---------- state ----------
  let settings: SettingsState = loadSettings();
  const qParam = params.get('q');
  let userPickedQuality = settings.quality !== 'medium' || qParam !== null;
  if (qParam === 'high' || qParam === 'medium' || qParam === 'low') settings = { ...settings, quality: qParam };
  const decoded = decodeLinkState(window.location.search);
  let scenario: Scenario = decoded.ok ? decoded.value.scenario : defaultScenario();
  let city: CityGraph = engine.generateCity(scenario.seed, scenario.citySize);
  const knownIds = () => new Set(city.nodes.map((n) => n.id));
  {
    const ok = knownIds();
    const filtered = scenario.initialFailures.filter((id) => ok.has(id));
    if (filtered.length !== scenario.initialFailures.length) scenario = normalizeScenario({ ...scenario, initialFailures: filtered });
  }
  let baseline: PlanEvaluation = engine.evaluateBaseline(city, scenario);
  let frames: readonly TickFrame[] = baseline.frames;
  let source = 'baseline';
  let tick = 0;
  let playing = false;
  let speed: PlaybackSpeed = 2;
  let acc = 0;
  const evalCache = new Map<string, PlanEvaluation>();
  const proposals = new Map<string, Plan>();
  let outcome: CouncilOutcome | null = null;
  let selectedPlan: string | null = null;
  let slotA: string | null = null;
  let slotB: string | null = null;
  let showing: Showing = 'a';
  let hero: NodeId | null = null;
  let paceTimers: number[] = [];
  let hlTimer = 0;
  let linkTimer = 0;
  let lastLinkWrite = 0;
  let activeBeat: number | null = null;
  let presets: ScenarioPreset[] = [];
  let fpsLow = 0;
  const unsubs: (() => void)[] = [];

  // ---------- ui context ----------
  const actions: Actions = {
    runCouncil: () => runCouncil({ instant: false }),
    selectPlan: (id) => selectPlan(id),
    setCompare: (slot, id) => setCompare(slot, id),
    setShowing: (s) => setShowing(s),
    focusNodes: (ids) => focusNodes(ids),
    selectNode: (id) => selectNode(id),
    toggleNode: (id) => bus.emit('node:toggle', { nodeId: id }),
    togglePlay: () => setPlaying(!playing),
    setSpeed: (s) => setSpeed(s),
    seek: (t, scrubbing) => seek(t, scrubbing),
    beat: (n) => void beat(n),
    loadPreset: (id) => void loadPreset(id),
    copyLink: () => copyLink(),
    applySettings: (p) => applySettings(p),
    setCinema: (on) => document.body.classList.toggle('cinema', on),
  };
  const ctx: UiContext = { bus, actions, city: () => city, scenario: () => scenario, frames: () => frames, tick: () => tick, settings: () => settings };

  // ---------- DOM ----------
  const ui = h('div', { id: 'ui' });
  root.append(ui);
  const chrome = createChrome(ctx, root);
  const agentLog = createAgentLog(ctx);
  const rightRail = createRightRail(ctx);
  const timeline = createTimeline(ctx);
  const kpis = createKpiChips(ctx);
  const nodeChip = createNodeChip(ctx, (id) => scene.projectNode(id), stage);
  const drawer = createSettingsDrawer(ctx);
  const shareBtn = h('button', { class: 'ibtn', 'aria-label': 'Copy share link', title: 'Copy share link (S)', onClick: () => void copyLink() });
  shareBtn.innerHTML = icon('link', 18);
  const cinemaBtn = h('button', { class: 'ibtn', 'aria-label': 'Hide panels for recording (H)', title: 'Hide panels (H)', onClick: () => actions.setCinema(true) });
  cinemaBtn.innerHTML = icon('eye', 18);
  const tools = h('div', { class: 'tools glass' }, cinemaBtn, shareBtn, drawer.button);
  ui.append(...chrome.elements, kpis, tools, agentLog, rightRail.el, timeline.el, nodeChip.layer, drawer.el);
  if (window.innerWidth < 1100) {
    agentLog.classList.add('collapsed');
    rightRail.el.classList.add('collapsed');
  }
  document.body.classList.toggle('reduced', settings.reducedMotion);

  // ---------- helpers ----------
  const frameNow = (): TickFrame => frames[clamp(tick, 0, frames.length - 1)]!;
  const planById = (id: string | null): Plan | null => (id ? outcome?.verifiedPlans.find((p) => p.id === id) ?? proposals.get(id) ?? null : null);
  const planLabel = (p: Plan | null): string => (p ? STRATEGY_LABELS[p.strategy as PlanStrategyId] ?? p.title : 'Baseline');
  const toast = (text: string, level: 'info' | 'warn' | 'error' = 'info') => bus.emit('ui:toast', { level, text });
  const getEval = (id: string): PlanEvaluation | null => {
    const cached = evalCache.get(id);
    if (cached) return cached;
    const plan = planById(id);
    if (!plan) return null;
    const ev = engine.evaluatePlan(city, scenario, plan);
    evalCache.set(id, ev);
    return ev;
  };
  const displayedEval = (): PlanEvaluation => {
    if (slotA && slotB) return (showing === 'b' ? getEval(slotB) : showing === 'a' ? getEval(slotA) : null) ?? baseline;
    if (selectedPlan) return getEval(selectedPlan) ?? baseline;
    return baseline;
  };

  function emitTick(scrubbing: boolean): void {
    bus.emit('timeline:tick', { tick, frame: frameNow(), scrubbing });
  }
  function emitTimeline(): void {
    const ev = displayedEval();
    frames = ev.frames;
    source = ev === baseline ? 'baseline' : ev.planId;
    tick = clamp(tick, 0, frames.length - 1);
    bus.emit('timeline:ready', { source, frames });
    scene.setTimeline(tick, frameNow());
    emitTick(true);
    if (slotA && slotB) timeline.setSource(`${showing === 'baseline' ? 'Baseline' : showing === 'a' ? 'A' : 'B'} · ${planLabel(planById(showing === 'b' ? slotB : slotA))}`.replace('Baseline · Baseline', 'Baseline'), showing === 'baseline' ? 'baseline' : showing);
    else if (selectedPlan) timeline.setSource(planLabel(planById(selectedPlan)), 'plan');
    else timeline.setSource('Baseline', 'baseline');
    scheduleLink();
  }

  // ---------- playback ----------
  function setPlaying(p: boolean): void {
    if (p && tick >= frames.length - 1) {
      tick = 0;
      scene.setTimeline(0, frameNow());
      emitTick(true);
    }
    playing = p;
    acc = 0;
    scene.setAutoOrbit(p && tick < 40);
    bus.emit('playback:set', { playing, speed });
    scheduleLink();
  }
  function setSpeed(s: PlaybackSpeed): void {
    speed = s;
    bus.emit('playback:set', { playing, speed });
  }
  function seek(t: number, scrubbing: boolean): void {
    if (scrubbing && playing) setPlaying(false);
    tick = clamp(Math.round(t), 0, frames.length - 1);
    scene.setTimeline(tick, frameNow());
    emitTick(scrubbing);
    scheduleLink();
  }
  function advance(): void {
    tick++;
    const f = frameNow();
    scene.applyFrame(f);
    for (const e of f.events) scene.playCascadeEvent(e);
    bus.emit('timeline:tick', { tick, frame: f, scrubbing: false });
    if (f.events.length) bus.emit('sim:events', { events: f.events });
    if (tick >= frames.length - 1) setPlaying(false);
    else scheduleLink();
  }
  let last = performance.now();
  const loop = (t: number) => {
    const dt = Math.min(0.1, (t - last) / 1000);
    last = t;
    if (playing) {
      acc += dt * TICKS_PER_SEC * speed;
      let guard = 0;
      while (acc >= 1 && playing && guard++ < 12) {
        acc -= 1;
        advance();
      }
    }
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);

  // ---------- link state ----------
  const currentLink = (): LinkState => {
    const strat = (id: string | null) => planById(id)?.strategy;
    const sa = strat(slotA), sb = strat(slotB);
    const plan = slotA && slotB ? undefined : strat(selectedPlan);
    return {
      scenario,
      ...(scenario.initialFailures.length || tick > 0 ? { tick } : {}),
      ...(plan ? { plan } : {}),
      ...(sa && sb ? { compare: [sa, sb] as const } : {}),
    };
  };
  function scheduleLink(): void {
    if (linkTimer) return;
    const wait = Math.max(0, 350 - (performance.now() - lastLinkWrite));
    linkTimer = window.setTimeout(() => {
      linkTimer = 0;
      lastLinkWrite = performance.now();
      bus.emit('link:update', { link: currentLink() });
    }, wait);
  }
  unsubs.push(bus.on('link:update', ({ link }) => {
    const qs = encodeLinkState(link);
    const q = params.get('q');
    history.replaceState(null, '', `${window.location.pathname}?${qs}${q ? `&q=${q}` : ''}`);
  }));
  async function copyLink(): Promise<void> {
    bus.emit('link:update', { link: currentLink() });
    const url = window.location.href;
    try {
      await navigator.clipboard.writeText(url);
      toast('Share link copied. Open it in a new tab to see the identical state.');
    } catch {
      const ta = h('textarea', { style: 'position:fixed;opacity:0' }) as HTMLTextAreaElement;
      ta.value = url;
      document.body.append(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
      toast('Share link copied.');
    }
  }

  // ---------- scenario ----------
  async function reload(next: Scenario, o: { autoplay: boolean; remount?: boolean }): Promise<void> {
    paceTimers.forEach((t) => clearTimeout(t));
    paceTimers = [];
    const regen = next.seed !== scenario.seed || next.citySize !== scenario.citySize;
    scenario = next;
    if (regen || o.remount) {
      city = engine.generateCity(next.seed, next.citySize);
      scenario = normalizeScenario({ ...next, initialFailures: next.initialFailures.filter((id) => knownIds().has(id)) });
      await remountScene();
      pickHero();
    }
    chrome.setPresets(presets, presets.find((p) => samePreset(p.scenario, scenario))?.id ?? 'custom');
    baseline = engine.evaluateBaseline(city, scenario);
    evalCache.clear(); proposals.clear();
    outcome = null; selectedPlan = null; slotA = null; slotB = null; showing = 'a';
    frames = baseline.frames;
    source = 'baseline';
    tick = 0;
    scene.setPlanPreview(null);
    scene.highlightNodes([]);
    scene.setTimeline(0, frames[0]!);
    bus.emit('scenario:loaded', { scenario, city });
    bus.emit('timeline:ready', { source, frames });
    timeline.setSource('Baseline', 'baseline');
    emitTick(true);
    nodeChip.open(nodeChip.current());
    setPlaying(o.autoplay && scenario.initialFailures.length > 0);
    scheduleLink();
  }
  bus.on('node:toggle', ({ nodeId }) => {
    const set = new Set(scenario.initialFailures);
    const turningOff = !set.has(nodeId);
    if (turningOff) set.add(nodeId);
    else set.delete(nodeId);
    const next = normalizeScenario({ ...scenario, initialFailures: [...set] });
    void reload(next, { autoplay: next.initialFailures.length > 0 }).then(() => {
      if (turningOff) {
        void cinematicCascade(nodeId);
        toast(`${city.nodes.find((n) => n.id === nodeId)?.name ?? nodeId} switched off. Watch the cascade.`);
      }
    });
  });
  let shotSeq = 0;
  /** Close-up on the failure, then pull back so the whole wave is readable. */
  async function cinematicCascade(id: NodeId): Promise<void> {
    const my = ++shotSeq;
    await scene.playShot('focus', id);
    if (my !== shotSeq) return;
    await new Promise((r) => setTimeout(r, settings.reducedMotion ? 0 : 1800));
    if (my !== shotSeq) return;
    await scene.playShot('overview');
  }
  async function remountScene(): Promise<void> {
    scene.dispose();
    await scene.mount(stage, city, { quality: settings.quality, lighting: settings.lighting, reducedMotion: settings.reducedMotion, maxPixelRatio: 2 });
    wireScene();
  }
  function pickHero(): void {
    // The hero must be the node the substation_out preset fails, otherwise beat 2 selects one substation and fails another.
    const calm = (presets.length ? presets : PRESETS).find((p) => p.id === 'substation_out');
    const fromPreset = calm?.scenario.initialFailures[0];
    hero = fromPreset && knownIds().has(fromPreset) ? fromPreset : pickHeroSubstation(city, (id) => engine.downstreamOf(city, id) as string[]);
  }
  function buildPresets(): void {
    const list: ScenarioPreset[] = [...PRESETS];
    pickHero();
    if (!list.some((p) => p.id === 'substation_out') && hero) {
      list.push({ id: 'substation_out', title: 'Substation out', blurb: 'The hero scenario: one substation takes pumps, a hospital and towers with it.', scenario: normalizeScenario({ ...defaultScenario(), initialFailures: [hero] }) });
    }
    presets = list;
    chrome.setPresets(list, list.find((p) => samePreset(p.scenario, scenario))?.id ?? 'custom');
    if (!list.some((p) => samePreset(p.scenario, scenario))) {
      const sel = ui.querySelector('select');
      sel?.append(h('option', { value: 'custom', selected: true }, 'Custom'));
    }
  }
  const samePreset = (a: Scenario, b: Scenario) => encodeLinkState({ scenario: a }) === encodeLinkState({ scenario: b });
  async function loadPreset(id: string): Promise<void> {
    const p = presets.find((x) => x.id === id);
    if (!p) return;
    await reload(normalizeScenario(p.scenario), { autoplay: p.scenario.initialFailures.length > 0 });
    if (p.scenario.initialFailures.length) scene.playShot('overview');
  }

  // ---------- scene wiring ----------
  function wireScene(): void {
    scene.onNodeClick((id) => bus.emit('node:click', { nodeId: id }));
    scene.onNodeHover((id) => bus.emit('node:hover', { nodeId: id }));
    scene.onPerf((fps) => {
      if (userPickedQuality || tick === 0 && !playing) return;
      fpsLow = fps < 26 ? fpsLow + 1 : 0;
      if (fpsLow >= 2) {
        fpsLow = 0;
        const q = scene.getQuality();
        if (q !== 'low') {
          const next: Quality = q === 'high' ? 'medium' : 'low';
          toast(`Frame rate was low (${Math.round(fps)} fps): switched graphics to ${next}.`, 'warn');
          applySettings({ quality: next }, true);
        }
      }
    });
  }
  bus.on('node:click', ({ nodeId }) => selectNode(nodeId));
  bus.on('node:hover', ({ nodeId }) => nodeChip.hover(nodeId));
  function selectNode(id: NodeId | null): void {
    nodeChip.open(id);
    bus.emit('node:focus', { nodeId: id });
    if (id) scene.focusNode(id);
  }
  function focusNodes(ids: readonly NodeId[]): void {
    scene.highlightNodes(ids);
    if (ids.length === 1) scene.focusNode(ids[0]!);
    clearTimeout(hlTimer);
    hlTimer = window.setTimeout(() => scene.highlightNodes([]), 3500);
  }

  // ---------- council ----------
  function refsOf(m: AgentMessage): NodeId[] {
    const p = m.payload;
    if (p.kind === 'note') return [...p.refs];
    if (p.kind === 'analysis') return [...new Set([...p.report.damaged, ...p.report.critical.map((c) => c.nodeId)])];
    if (p.kind === 'plan_proposal') return [...new Set(p.plan.actions.map((a) => a.nodeId))];
    if (p.kind === 'verification') return [...new Set((proposals.get(p.verdict.planId)?.actions ?? []).map((a) => a.nodeId))];
    if (p.kind === 'review') return [...new Set((planById(p.report.recommendedPlanId)?.actions ?? []).map((a) => a.nodeId))];
    return [];
  }
  function runCouncil(o: { instant: boolean }): void {
    paceTimers.forEach((t) => clearTimeout(t));
    paceTimers = [];
    proposals.clear();
    bus.emit('agents:start', { tick });
    const msgs: AgentMessage[] = [];
    let result: CouncilOutcome;
    try {
      const gen = council.deliberate({ city, scenario, frame: baseline.frames[clamp(tick, 0, baseline.frames.length - 1)]! });
      for (;;) {
        const r = gen.next();
        if (r.done) { result = r.value; break; }
        msgs.push(r.value);
      }
    } catch (err) {
      toast(`Council failed: ${(err as Error).message}`, 'error');
      bus.emit('agents:done', { outcome: emptyOutcome() });
      return;
    }
    const delay = (m: AgentMessage): number => {
      const k = m.payload.kind;
      return k === 'analysis' ? 1500 : k === 'review' ? 1700 : k === 'plan_proposal' ? 800 : k === 'verification' ? 700 : 900;
    };
    const finish = () => {
      outcome = result;
      bus.emit('agents:done', { outcome: result });
      scene.highlightNodes([]);
      scheduleLink();
    };
    if (o.instant || settings.reducedMotion) {
      for (const m of msgs) { if (m.payload.kind === 'plan_proposal') proposals.set(m.payload.plan.id, m.payload.plan); bus.emit('agents:message', { message: m }); }
      finish();
      return;
    }
    let t = 350;
    msgs.forEach((m, i) => {
      t += delay(m);
      paceTimers.push(window.setTimeout(() => {
        if (m.payload.kind === 'plan_proposal') proposals.set(m.payload.plan.id, m.payload.plan);
        bus.emit('agents:message', { message: m });
        const refs = refsOf(m);
        if (refs.length) scene.highlightNodes(refs);
        if (i === msgs.length - 1) paceTimers.push(window.setTimeout(finish, 900));
      }, t));
    });
  }
  function emptyOutcome(): CouncilOutcome {
    return { messages: [], analysis: { tick, damaged: [], downByDependency: [], onBackup: [], critical: [], baseline: baseline.metrics, findings: [] }, verifiedPlans: [], verdicts: {}, rejectedPlanIds: [], review: { ranking: [], recommendedPlanId: null, paretoFront: [], comparisons: [], rationale: [] } };
  }

  // ---------- plans / compare ----------
  function previewFor(id: string | null, slot: 'a' | 'b' | 'single'): void {
    const plan = planById(id);
    const ev = id ? getEval(id) : null;
    scene.setPlanPreview(plan && ev ? { plan, assignments: ev.assignments, slot } : null, slot);
  }
  function selectPlan(id: string | null): void {
    if (slotA || slotB) { slotA = slotB = null; scene.setPlanPreview(null); bus.emit('plan:compare', { a: null, b: null, comparison: null }); rightRail.setSlots(null, null); }
    selectedPlan = id;
    const ev = id ? getEval(id) : null;
    bus.emit('plan:select', { planId: id, evaluation: ev });
    scene.setPlanPreview(null);
    if (id) previewFor(id, 'single');
    emitTimeline();
  }
  function setCompare(slot: 'a' | 'b', id: string | null): void {
    if (slot === 'a') slotA = id; else slotB = id;
    if (selectedPlan) { selectedPlan = null; bus.emit('plan:select', { planId: null, evaluation: null }); scene.setPlanPreview(null, 'single'); }
    previewFor(slot === 'a' ? slotA : slotB, slot);
    if (slotA && slotB) {
      const ea = getEval(slotA)!, eb = getEval(slotB)!;
      showing = 'a';
      bus.emit('plan:compare', { a: ea, b: eb, comparison: engine.comparePlans(ea, eb) });
      rightRail.setShowing(showing);
      emitTimeline();
    } else {
      bus.emit('plan:compare', { a: null, b: null, comparison: null });
      rightRail.setSlots(slotA, slotB);
      emitTimeline();
    }
  }
  function setShowing(s: Showing): void {
    showing = s;
    rightRail.setShowing(s);
    emitTimeline();
  }
  const pickByStrategy = (s: string): Plan | undefined => outcome?.verifiedPlans.find((p) => p.strategy === s);

  // ---------- beats ----------
  async function beat(n: 1 | 2 | 3 | 4 | 5 | 6): Promise<void> {
    activeBeat = n;
    chrome.markBeat(n);
    chrome.hint(null);
    // later beats need the rails, not the node chip floating over them
    if (n >= 4) nodeChip.open(null);
    switch (n) {
      case 1:
        setPlaying(false);
        if (tick !== 0) seek(0, false);
        selectNode(null);
        chrome.showTitle();
        await scene.playShot('reveal');
        chrome.hint('Next: 2 - click the glowing substation and flip its switch.');
        break;
      case 2: {
        if (!hero) return;
        if (nodeChip.current() === hero) {
          if (!scenario.initialFailures.length) void loadPreset('substation_out');
          else bus.emit('node:toggle', { nodeId: hero });
        }
        else {
          selectNode(hero);
          scene.highlightNodes([hero]);
          clearTimeout(hlTimer);
          hlTimer = window.setTimeout(() => scene.highlightNodes([]), 4000);
          chrome.hint('Press 2 again (or "Switch off" in the chip) to fail it.');
        }
        break;
      }
      case 3:
        selectNode(null);
        if (!scenario.initialFailures.length && hero) {
          setSpeed(4);
          await loadPreset('substation_out');
        } else {
          seek(0, false);
          scene.playShot('overview');
          setSpeed(4);
          setPlaying(true);
        }
        break;
      case 4:
        if (!scenario.initialFailures.length && hero) {
          setSpeed(4);
          await loadPreset('substation_out');
          await new Promise((r) => setTimeout(r, 3200));
        }
        void scene.playShot('overview');
        runCouncil({ instant: false });
        break;
      case 5: {
        if (!outcome) runCouncil({ instant: true });
        if (!outcome) return;
        const ps = outcome.verifiedPlans;
        const a = pickByStrategy('greedy_people') ?? ps[0];
        const b = pickByStrategy('hospital_first') ?? ps.find((p) => p.id !== a?.id);
        if (!a || !b) { toast('Need two verified plans to compare.', 'warn'); return; }
        setCompare('a', a.id);
        setCompare('b', b.id);
        rightRail.openTab('compare');
        scene.playShot('overview');
        break;
      }
      case 6: {
        if (!outcome) runCouncil({ instant: true });
        if (!outcome) return;
        if (!(slotA && slotB)) {
          const rec = planById(outcome.review.recommendedPlanId) ?? outcome.verifiedPlans[0];
          if (rec) selectPlan(rec.id);
        }
        seek(Math.max(0, scenario.planStartTick - 1), false);
        setSpeed(4);
        setPlaying(true);
        scene.playShot('overview');
        chrome.hint('Drag the scrubber to replay; press S to copy the share link.');
        break;
      }
    }
  }

  // ---------- settings ----------
  function applySettings(p: Partial<SettingsState>, auto = false): void {
    settings = { ...settings, ...p };
    if (p.quality && !auto) userPickedQuality = true;
    saveSettings(settings);
    if (p.quality) scene.setQuality(p.quality);
    if (p.lighting) scene.setLighting(p.lighting);
    if (p.reducedMotion !== undefined) {
      scene.setReducedMotion(p.reducedMotion);
      document.body.classList.toggle('reduced', p.reducedMotion);
    }
    if (p.showLinks !== undefined) scene.setLinksVisible(p.showLinks);
    drawer.sync(settings);
  }

  // ---------- toasts ----------
  let toastEl: HTMLElement | null = null;
  let toastTimer = 0;
  bus.on('ui:toast', ({ level, text }) => {
    toastEl?.remove();
    toastEl = h('div', { class: `toast glass ${level}`, role: 'status' }, text);
    ui.append(toastEl);
    clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => toastEl?.remove(), 3600);
  });
  bus.on('timeline:tick', () => { if (activeBeat === 1) activeBeat = null; });

  // ---------- keyboard ----------
  const onKey = (e: KeyboardEvent) => {
    const t = e.target as HTMLElement | null;
    if (t && (t.tagName === 'INPUT' && (t as HTMLInputElement).type !== 'range' || t.tagName === 'SELECT' || t.tagName === 'TEXTAREA')) return;
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === ' ') { if (t && t.tagName === 'BUTTON') return; e.preventDefault(); setPlaying(!playing); return; }
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      if (t && t.tagName === 'INPUT') return;
      e.preventDefault();
      seek(tick + (e.key === 'ArrowRight' ? 1 : -1) * (e.shiftKey ? 8 : 1), true);
      return;
    }
    if (e.key >= '1' && e.key <= '6') { void beat(Number(e.key) as 1 | 2 | 3 | 4 | 5 | 6); return; }
    switch (e.key.toLowerCase()) {
      case 's': void copyLink(); break;
      case 'l': applySettings({ showLinks: !settings.showLinks }); break;
      case 'h': document.body.classList.toggle('cinema'); break;
      case 'c': if (outcome) void beat(5); break;
      case 'escape': selectNode(null); document.body.classList.remove('cinema'); break;
    }
  };
  window.addEventListener('keydown', onKey);
  unsubs.push(() => window.removeEventListener('keydown', onKey));
  const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
  if (mq.matches && !localStorage.getItem('cc.settings')) applySettings({ reducedMotion: true });

  // ---------- boot ----------
  void (async () => {
    buildPresets();
    if (decoded.ok === false) toast(`Link ignored: ${decoded.errors.join('; ')}`, 'warn');
    else if (decoded.warnings.length) toast(`Link note: ${decoded.warnings[0]}`, 'warn');
    await scene.mount(stage, city, { quality: settings.quality, lighting: settings.lighting, reducedMotion: settings.reducedMotion, maxPixelRatio: 2 });
    wireScene();
    scene.setLinksVisible(settings.showLinks);
    bus.emit('scenario:loaded', { scenario, city });
    bus.emit('timeline:ready', { source, frames });
    const link = decoded.ok ? decoded.value : null;
    tick = clamp(link?.tick ?? 0, 0, frames.length - 1);
    scene.setTimeline(tick, frameNow());
    emitTick(true);
    bus.emit('playback:set', { playing, speed });
    drawer.sync(settings);
    chrome.hideLoading();
    // restore plan / compare from the link (deterministic council -> same plans)
    if (link && (link.plan || link.compare) && scenario.initialFailures.length) {
      runCouncil({ instant: true });
      if (link.compare) {
        const a = pickByStrategy(link.compare[0]), b = pickByStrategy(link.compare[1]);
        if (a && b) { setCompare('a', a.id); setCompare('b', b.id); }
      } else if (link.plan) {
        const p = pickByStrategy(link.plan);
        if (p) selectPlan(p.id);
      }
      seek(tick, false);
    }
    if (!link?.tick && !(link?.plan || link?.compare)) {
      chrome.showTitle();
      await scene.playShot('reveal');
      chrome.hint('Click a facility, or press 2 to flip the hero switch. Keys 1-6 run the demo.');
    }
  })();

  return bus;
}
