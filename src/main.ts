/**
 * Boot - OWNER: Coder B.
 */
import './styles/main.css';
import { createCouncil } from './agents';
import { createEngine } from './engine';
import { createScene } from './scene';
import { startApp } from './ui/controller';

const root = document.querySelector<HTMLElement>('#app');
if (!root) throw new Error('#app root missing');
const engine = createEngine();
const scene = createScene();
const bus = startApp({ root, engine, council: createCouncil(engine), scene });

if (new URLSearchParams(location.search).has('debug')) {
  (window as unknown as Record<string, unknown>)['__cc'] = { engine, scene, bus };
  // tiny fps probe: real rAF rate (not the scene's own estimate) + renderer counters
  const probe = document.createElement('div');
  probe.className = 'fps-probe';
  probe.setAttribute('aria-hidden', 'true');
  document.body.append(probe);
  let frames = 0, t0 = performance.now();
  const tick = (t: number) => {
    frames++;
    if (t - t0 >= 500) {
      const fps = (frames * 1000) / (t - t0);
      const s = scene.getStats();
      probe.textContent = `${fps.toFixed(0)} fps · ${s.drawCalls} draws · ${(s.triangles / 1000).toFixed(0)}k tris · ${s.quality}`;
      probe.dataset['fps'] = fps.toFixed(1);
      frames = 0;
      t0 = t;
    }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}
