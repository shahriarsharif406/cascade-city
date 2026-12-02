---
inclusion: fileMatch
fileMatchPattern: "{src/engine,src/agents,src/contracts,tests}/**"
---
# Testing rules

1. **Every engine or agent rule has a property test.** If you add or change behaviour described in a spec's design.md, add/extend a property `P<n>` and cite it in the test file header (`P<n> - <name> (spec: <path>#P<n>, requirement R<x>)`).
2. **Layout:** `tests/property/pNN-<slug>.test.ts` (fast-check, run by `npm run test:pbt`), `tests/unit/**` (examples, fixtures, perf), `tests/scene/**` (Coder B, Node-only scene graph checks).
3. **fast-check config:** always pass `FC_PARAMS` from `tests/support/arbitraries.ts`. Default 200 runs; `FC_RUNS=1000 npm run test:pbt` before submission. Reproduce failures with `FC_SEED=<seed>` (fast-check prints seed + path).
4. **Shrunk counterexamples become regression tests** in `tests/unit/regressions.test.ts` with the seed in the test name.
5. **Generators live in `tests/support/arbitraries.ts`** (`arbSeed`, `arbSize`, `arbScenario`, add `arbCityWithFailures`, `arbPlanFor(city, scenario)`, `arbActionLog`). Keep cities small/medium in properties for speed; large only in one smoke property.
6. **Determinism:** tests never use `Math.random`/`Date.now`; compare whole objects with `toEqual`.
7. **Budget:** `npm run test:pbt` must finish < 60 s locally (it runs on every engine save via a hook).
