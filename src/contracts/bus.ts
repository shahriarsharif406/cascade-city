/**
 * CONTRACT - AppBus: tiny typed event emitter shared by UI, scene glue, engine glue and agents glue.
 * FROZEN. Engine and agents modules themselves stay bus-free (pure); the controller in src/ui/
 * bridges them onto the bus.
 */
import type { AgentMessage, CouncilOutcome } from './agents';
import type { CityGraph, NodeId } from './city';
import type { PlanComparison, PlanEvaluation } from './plan';
import type { LinkState, Scenario } from './scenario';
import type { SimEvent, TickFrame } from './sim';

export type PlaybackSpeed = 1 | 2 | 4 | 8;

export interface AppEvents {
  /** New city/scenario loaded (boot, URL change, reset). */
  'scenario:loaded': { scenario: Scenario; city: CityGraph };
  /** User toggled a node's switch. Controller updates scenario.initialFailures and re-simulates. */
  'node:toggle': { nodeId: NodeId };
  'node:click': { nodeId: NodeId };
  'node:hover': { nodeId: NodeId | null };
  'node:focus': { nodeId: NodeId | null };
  /** Baseline or plan timeline (re)computed. */
  'timeline:ready': { source: 'baseline' | string; frames: readonly TickFrame[] };
  /** Current displayed tick changed (playback or scrub). */
  'timeline:tick': { tick: number; frame: TickFrame; scrubbing: boolean };
  /** Events that happened on the displayed tick during forward playback. */
  'sim:events': { events: readonly SimEvent[] };
  'playback:set': { playing: boolean; speed: PlaybackSpeed };
  'agents:start': { tick: number };
  'agents:message': { message: AgentMessage };
  'agents:done': { outcome: CouncilOutcome };
  'plan:select': { planId: string | null; evaluation: PlanEvaluation | null };
  'plan:compare': { a: PlanEvaluation; b: PlanEvaluation; comparison: PlanComparison } | { a: null; b: null; comparison: null };
  /** Shareable link state changed; controller writes it to location (history.replaceState). */
  'link:update': { link: LinkState };
  'ui:toast': { level: 'info' | 'warn' | 'error'; text: string };
}

export type BusHandler<T> = (payload: T) => void;

export interface AppBus<E extends object = AppEvents> {
  on<K extends keyof E>(type: K, handler: BusHandler<E[K]>): () => void;
  once<K extends keyof E>(type: K, handler: BusHandler<E[K]>): () => void;
  emit<K extends keyof E>(type: K, payload: E[K]): void;
  /** Remove all handlers (tests / HMR). */
  clear(): void;
}

/**
 * Synchronous emitter. Handlers run in subscription order; a throwing handler is reported via
 * console.error and does not stop the others. Unsubscribing during emit is safe.
 */
export function createBus<E extends object = AppEvents>(): AppBus<E> {
  const handlers = new Map<keyof E, Set<BusHandler<unknown>>>();
  const bus: AppBus<E> = {
    on(type, handler) {
      let set = handlers.get(type);
      if (!set) {
        set = new Set();
        handlers.set(type, set);
      }
      set.add(handler as BusHandler<unknown>);
      return () => {
        set.delete(handler as BusHandler<unknown>);
      };
    },
    once(type, handler) {
      const off = bus.on(type, (p) => {
        off();
        handler(p);
      });
      return off;
    },
    emit(type, payload) {
      const set = handlers.get(type);
      if (!set) return;
      for (const h of [...set]) {
        try {
          h(payload);
        } catch (err) {
          console.error(`[bus] handler for "${String(type)}" threw`, err);
        }
      }
    },
    clear() {
      handlers.clear();
    },
  };
  return bus;
}
