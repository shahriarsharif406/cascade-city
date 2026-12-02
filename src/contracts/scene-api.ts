/**
 * CONTRACT - 3D scene API (implemented by Coder B in src/scene/). FROZEN.
 * The scene is a pure VIEW: it never imports src/engine or src/agents and never decides outcomes.
 * It receives a CityGraph once, then frames/events to display.
 */
import type { CityGraph, NodeId } from './city';
import type { CrewAssignment, Plan } from './plan';
import type { SimEvent, TickFrame } from './sim';

/** Visual states. Derived from NodeFrame by `visualStateOf` (below) unless overridden. */
export type NodeVisualState =
  | 'operational'
  | 'on_backup'
  /** on_backup with backupFraction <= LOW_BACKUP_FRACTION: pulsing warning. */
  | 'backup_low'
  | 'down_dependency'
  | 'failed'
  | 'repairing';
export const LOW_BACKUP_FRACTION = 0.25;

export interface NodeVisualDetail {
  /** 0..1 */
  readonly backupFraction?: number | null;
  /** 0..1 */
  readonly repairProgress?: number | null;
}

export type CameraShot = 'reveal' | 'overview' | 'street' | 'focus';
export type LightingPreset = 'day' | 'golden_hour';

export interface PlanPreview {
  readonly plan: Plan;
  readonly assignments: readonly CrewAssignment[];
  /** 'a' | 'b' tints routes for compare mode (A = cyan family, B = coral family). */
  readonly slot: 'a' | 'b' | 'single';
}

export interface SceneOptions {
  /** Device-pixel-ratio cap (performance). Default 2. */
  readonly maxPixelRatio?: number;
  readonly lighting?: LightingPreset;
  /** Disable post-processing / shadows for low-end devices. */
  readonly quality?: 'high' | 'medium' | 'low';
  readonly reducedMotion?: boolean;
}

export type Unsubscribe = () => void;

export interface SceneAPI {
  /** Build the city (buildings, terrain, water, trees, roads, depot) into `el`. Resolves when first frame rendered. */
  mount(el: HTMLElement, city: CityGraph, opts?: SceneOptions): Promise<void>;
  /** Remove everything, release GPU resources, detach listeners. Safe to call twice. */
  dispose(): void;
  setNodeVisualState(id: NodeId, state: NodeVisualState, detail?: NodeVisualDetail): void;
  /** Bulk update for a frame: statuses, backup gauges, crew vehicles positions. Idempotent. */
  applyFrame(frame: TickFrame): void;
  /**
   * Animate a single event (shockwave on failure, flowing pulse along the edge cause->node on
   * cascade_failure delayed by depth * CASCADE_STAGGER_MS, sparks on repair_completed, etc.).
   * Purely cosmetic; must not change the persistent visual state (applyFrame owns that).
   */
  playCascadeEvent(event: SimEvent): void;
  /** Scrubber moved: show `frame` without event animations (reduced to state). */
  setTimeline(tick: number, frame: TickFrame): void;
  onNodeClick(cb: (id: NodeId) => void): Unsubscribe;
  onNodeHover(cb: (id: NodeId | null) => void): Unsubscribe;
  /** Smooth camera move to a node (null = back to overview). */
  focusNode(id: NodeId | null): void;
  /** Emphasise nodes mentioned by an agent message (outline glow); [] clears. */
  highlightNodes(ids: readonly NodeId[]): void;
  /** Draw crew routes/arcs + order badges for a plan; null clears. Up to two previews (compare). */
  setPlanPreview(preview: PlanPreview | null, slot?: 'a' | 'b' | 'single'): void;
  /** Camera choreography used in the demo. Resolves when the move ends. */
  playShot(shot: CameraShot, target?: NodeId): Promise<void>;
  setLighting(preset: LightingPreset): void;
  /** Project a node to screen pixels for anchoring small HTML chips. null if off-screen. */
  projectNode(id: NodeId): { x: number; y: number } | null;
}

export const CASCADE_STAGGER_MS = 220;

/** Pure mapping used by both the scene and the UI legend. */
export function visualStateOf(frame: { status: string; backupFraction: number | null; repairProgress: number | null }): NodeVisualState {
  if (frame.status === 'failed') return frame.repairProgress !== null ? 'repairing' : 'failed';
  if (frame.status === 'down_dependency') return 'down_dependency';
  if (frame.status === 'on_backup') {
    return frame.backupFraction !== null && frame.backupFraction <= LOW_BACKUP_FRACTION ? 'backup_low' : 'on_backup';
  }
  return 'operational';
}
