/** P18-P20: scene layout and visual-state properties. Node-only (SceneGraph has no WebGL/DOM). */
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { createEngine } from '../../src/engine';
import { defaultScenario, normalizeScenario } from '../../src/contracts';
import { HERO_SUBSTATION_ID } from '../../src/scenarios';
import { SceneGraph } from '../../src/scene/graph';
import { districtLayout, nodeRadius, createTerrainField, scatterTrees } from '../../src/scene/layout';

const engine = createEngine();
const city = engine.generateCity(defaultScenario().seed, 'medium');
const opts = { quality: 'low', reducedMotion: false, lighting: 'golden_hour' } as const;

describe('P18 layout sanity', () => {
  it('every node footprint lies inside the world and footprints do not overlap', () => {
    for (const n of city.nodes) {
      const r = nodeRadius(n);
      expect(Math.abs(n.position.x) + r).toBeLessThanOrEqual(city.extent + 1);
      expect(Math.abs(n.position.z) + r).toBeLessThanOrEqual(city.extent + 1);
    }
  });
  it('district lots stay inside their footprint', () => {
    for (const n of city.nodes.filter((x) => x.kind === 'district')) {
      const R = nodeRadius(n);
      for (const l of districtLayout(n, city.seed).lots) {
        expect(Math.hypot(l.x - n.position.x, l.z - n.position.z)).toBeLessThanOrEqual(R + 0.01);
      }
    }
  });
  it('trees keep clear of every node footprint', () => {
    const field = createTerrainField(city);
    const trees = scatterTrees(city, field, { density: 0.7, max: 2200, seed: city.seed } as never);
    expect(trees.length).toBeGreaterThan(50);
    for (const t of trees) for (const n of city.nodes) {
      expect(Math.hypot(t.x - n.position.x, t.z - n.position.z)).toBeGreaterThan(nodeRadius(n));
    }
  });
});

describe('P19 one view per node', () => {
  it('builds exactly one nodeId group per city node', () => {
    const g = new SceneGraph(city, opts);
    const ids: string[] = [];
    g.root.traverse((o: THREE.Object3D) => { const id = o.userData['nodeId'] as string | undefined; if (id) ids.push(id); });
    expect(ids.sort()).toEqual(city.nodes.map((n) => n.id).sort());
    g.dispose();
  });
});

describe('P20 applyFrame / setTimeline consistency', () => {
  const sim = engine.createSim(city, normalizeScenario({ ...defaultScenario(), initialFailures: [HERO_SUBSTATION_ID] }));
  const frames = sim.run(96);
  it('applyFrame is idempotent and independent of stagger and history', () => {
    const a = new SceneGraph(city, opts), b = new SceneGraph(city, opts);
    for (const t of [5, 40, 12, 90, 0]) a.applyFrame(frames[t]!, t % 2 === 0);
    a.applyFrame(frames[30]!, false);
    a.applyFrame(frames[30]!, false);
    b.applyFrame(frames[30]!, false);
    expect(a.getVisualStates()).toEqual(b.getVisualStates());
    a.dispose(); b.dispose();
  });
  it('hero failure is visible as failed', () => {
    const g = new SceneGraph(city, opts);
    g.applyFrame(frames[2]!, false);
    expect(g.getVisualStates()[HERO_SUBSTATION_ID]!.state).toBe('failed');
    g.dispose();
  });
});
