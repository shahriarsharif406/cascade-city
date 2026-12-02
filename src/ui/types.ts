import type { AppBus, CityGraph, NodeId, PlaybackSpeed, Scenario, TickFrame } from '../contracts';
import type { Quality } from '../scene/quality';
import type { LightingPreset } from '../contracts';

export type Showing = 'baseline' | 'a' | 'b';

export interface SettingsState {
  quality: Quality;
  lighting: LightingPreset;
  reducedMotion: boolean;
  showLinks: boolean;
  narration: boolean;
}

export interface Actions {
  runCouncil(): void;
  selectPlan(planId: string | null): void;
  /** Assign a plan to compare slot A or B (null clears the slot). */
  setCompare(slot: 'a' | 'b', planId: string | null): void;
  setShowing(s: Showing): void;
  focusNodes(ids: readonly NodeId[]): void;
  selectNode(id: NodeId | null): void;
  toggleNode(id: NodeId): void;
  togglePlay(): void;
  setSpeed(s: PlaybackSpeed): void;
  seek(tick: number, scrubbing: boolean): void;
  beat(n: 1 | 2 | 3 | 4 | 5 | 6): void;
  loadPreset(id: string): void;
  copyLink(): Promise<void>;
  applySettings(patch: Partial<SettingsState>): void;
  setCinema(on: boolean): void;
}

export interface UiContext {
  readonly bus: AppBus;
  readonly actions: Actions;
  city(): CityGraph;
  scenario(): Scenario;
  frames(): readonly TickFrame[];
  tick(): number;
  settings(): SettingsState;
}

export function collapsible(rail: HTMLElement, btn: HTMLElement, key: string): void {
  btn.addEventListener('click', () => {
    rail.classList.toggle('collapsed');
    btn.setAttribute('aria-expanded', String(!rail.classList.contains('collapsed')));
  });
  void key;
}
