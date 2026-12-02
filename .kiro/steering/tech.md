---
inclusion: always
---
# Tech stack and rules

- **Vite + TypeScript strict** (`noUncheckedIndexedAccess`, `verbatimModuleSyntax`). Use `import type` for types.
- **Three.js vanilla** (no React, no react-three-fiber). Addons from `three/addons/...`.
- **Static site, no backend.** Deploy to GitHub Pages (`VITE_BASE=/<repo>/ npm run build`) or Vercel (default base `/`). No API keys required to run.
- **Tests:** vitest + fast-check. `npm test` (all), `npm run test:pbt` (property suite only), `npm run typecheck`, `npm run build`.
- **Contracts are frozen:** `src/contracts/**` is the single source of truth. Coders do not edit it; propose changes in `CONTRACT_CHANGES.md`.
- **Purity:** `src/engine/**` and `src/agents/**` must not import DOM, Three.js, `src/scene`, or `src/ui`; no `Math.random`, `Date.now`, `performance.now`. Randomness only via `createRng(deriveSeed(seed, label))`.
- **Layering:** `scene` never imports `engine` or `agents`. Only `src/ui/controller.ts` wires engine + agents + scene via the `AppBus`.
- **State is JSON:** no Maps/Sets/classes in `SimState`, frames, plans or messages.
- **Dependencies:** keep runtime deps to `three` only. Ask before adding anything else.
- **Style:** small modules (< 300 lines), named exports, no default exports, no `any` (use `unknown` + narrowing).
