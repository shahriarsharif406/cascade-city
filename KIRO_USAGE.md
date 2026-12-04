# How Kiro is used in CASCADE//CITY

This is a truthful log. It separates three things:

- **Authored in Kiro format**: files that follow Kiro's conventions (specs, steering, hooks, custom-agent configs) and live in `/.kiro`.
- **Used as the build plan**: the specs and steering were the actual plan the code was written against (task lists, requirement ids, correctness properties).
- **Exercised in the Kiro IDE**: a Kiro session actually ran it (a hook fired, a spec task was executed by Kiro, an agent was invoked). Only rows marked so below have happened.

As of 2026-12-03 the first version of the code was written **outside the Kiro IDE** (AI coding assistants working from these specs). No Kiro IDE session has run on this repository yet. The plan is to open the repo in Kiro next, run the hooks/agents/spec tasks there, and record the real results in the "Kiro sessions" section at the bottom. Nothing in this file claims a Kiro run that has not happened.

| Kiro feature | Where | What it does for this project | Status |
|---|---|---|---|
| Spec-driven development | `.kiro/specs/{cascade-engine,agent-planner,city-scene}/` | EARS requirements -> design with numbered correctness properties -> ordered tasks mapped to requirement ids | Authored in Kiro format; **used as the build plan** (all tasks ticked against real code + tests). Not yet executed via Kiro's spec task runner. |
| Steering | `.kiro/steering/{product,tech,design-style,testing}.md` | Product honesty rules, stack/purity rules, visual rules, testing rules | Authored in Kiro format (front matter `inclusion: always` / `fileMatch` + `fileMatchPattern`); followed by hand. Not yet loaded by Kiro. |
| Hooks | `.kiro/hooks/*.kiro.hook` | PBT on engine save; contract-drift check; scene style guard; keep this file current; manual pre-submit gate | Authored in Kiro format. **Not yet triggered in Kiro.** |
| Custom agents | `.kiro/agents/{analyst,planner,verifier,reviewer}.json` | Dev-time mirrors of the in-app roles | Authored (Kiro custom-agent JSON). **Not yet invoked in Kiro.** |
| MCP | `.kiro/settings/mcp.json` | Optional `fetch` server for Three.js / fast-check docs | Authored, `disabled: true` so the repo works offline. Not used. |
| Property-based testing | `tests/property/`, `tests/scene/`, `tests/support/arbitraries.ts` | fast-check proofs of engine and agent invariants P1-P17 (+ scene P18-P20) | Implemented and green (`FC_RUNS=1000 npm run test:pbt`). Runs with plain `npm`, with or without Kiro. |

## 1. Specs (used as the build plan)
Three specs, each `requirements.md` (EARS: "WHEN ... THE SYSTEM SHALL ..."), `design.md` (modules, data flow, correctness properties), `tasks.md` (checkboxes citing requirement ids, in build order).
- **cascade-engine**: generation, AND/OR dependency evaluation, backups, crews, metrics, determinism, share links. Properties P1-P12.
- **agent-planner**: Analyst / Planner / Verifier / Reviewer behaviour and message protocol. Properties P5, P13-P17.
- **city-scene**: 3D scene, overlays, timeline, compare view, accessibility. Properties P18-P20.

The typed contracts (`src/contracts/`) were written from the design docs first, so the engine and the scene could be built in parallel against frozen interfaces. Contract changes go through `CONTRACT_CHANGES.md` (one applied so far: CC-1, the red-team draft strategy).

## 2. Steering
- `product.md` (always): "illustrative, not a prediction"; no unverified plan is ever shown; agents are algorithms, not LLMs.
- `tech.md` (always): strict TS, static site, purity rules (no `Math.random`/`Date.now` in engine/agents), layering.
- `design-style.md` (fileMatch `src/{scene,ui,styles}/**`): palette tokens, no dark navy, overlay size limits, 3D quality rules.
- `testing.md` (fileMatch engine/agents/contracts/tests): every rule needs a property test, fast-check config, seeds.

## 3. Hooks (authored, not yet run in Kiro)
| Hook file | Trigger (`when.type`) | Action (`then.type`) |
|---|---|---|
| `engine-pbt-on-save` | `fileEdited` on `src/engine/**`, `src/agents/**`, property tests | `runCommand`: `npm run test:pbt` |
| `contracts-drift-check` | `fileEdited` on `src/contracts/**` | `askAgent`: map impact on requirements/properties/tasks, require a CONTRACT_CHANGES entry |
| `scene-style-guard` | `fileEdited` on scene/ui/styles | `askAgent`: palette, overlay size, geometry quality, layering |
| `spec-change-usage-log` | `fileEdited` on `.kiro/**` | `askAgent`: update this file, tick verified tasks |
| `presubmit-gate` | `userTriggered` (manual) | `runCommand`: typecheck + 1000-run property tests + build |

## 4. Property-based testing (done, runs anywhere)
Correctness properties are written in the design docs first, then each gets a fast-check test whose header cites it (`P<n> - name (spec: path#P<n>, requirement R<x>)`). Highlights: P2 failures never heal without a repair; P3 determinism; P4 backups only drain; P5 a verified plan reproduces its claimed metrics; P7 cascade depth bounded by the longest dependency chain; P14 the Verifier rejects mutated plans (not a rubber stamp).
Counterexamples fast-check actually found during development: P12 exposed `-0` in generated coordinates (the JSON round trip lost the sign) -> fixed in the layout, kept as a regression in `tests/unit/regressions.test.ts`; P1 exposed a test-side bug (mobile generators live in runtime backups, not the city spec). P9 (monotone benefit) held for 5000 runs.
Last full run (2026-12-03): `npm test` 28 files / 103 tests green; `FC_RUNS=1000 npm run test:pbt` 21 property tests green.

## 5. Custom agents (authored, not yet invoked in Kiro)
- **analyst**: explains shrunk fast-check counterexamples against the tick algorithm.
- **planner**: picks the next task from tasks.md, test-first, respecting file ownership.
- **verifier**: runs typecheck/tests/build and reports which properties lack tests.
- **reviewer**: reviews diffs for layering, purity, honest copy and visual rules.

## 6. MCP
`fetch` (`uvx mcp-server-fetch`) to pull Three.js / fast-check docs into context. Disabled by default; enable in Kiro's MCP panel if `uv` is installed.

## Notes on file formats
Hook JSON (`enabled`, `name`, `description`, `version`, `when{type, patterns}`, `then{type: askAgent|runCommand, prompt|command}`), steering front matter (`inclusion: always | fileMatch | manual`, `fileMatchPattern`) and agent JSON (`name`, `description`, `prompt`, `tools`, `allowedTools`, `resources`, `mcpServers`, `useLegacyMcpJson`) follow Kiro's documented conventions as we understand them. They were reviewed by hand on 2026-12-03 but have **not yet been validated by the Kiro IDE itself**; if Kiro flags a schema problem when the repo is opened, the fix and the reason will be logged below.

## Kiro sessions (fill in from real runs only)
Checklist for the first Kiro session on this repo:
- [x] Open the repo in Kiro; confirm the 4 steering files load (always / fileMatch) and the 3 specs appear in the Specs panel. *(2026-12-04: opened in Restricted Mode, then full mode; specs visible)*
- [x] Invoke `@reviewer` agent: "Review the cascade-engine implementation against its spec." *(2026-12-04: 16 tool calls, 0.54 credits, 32s — verdict: all R1-R9 implemented, all tasks 0-10 complete)*
- [x] Invoke `@analyst` agent: "Check property P7 — does cascade depth >= 3 hold for substation_out scenario?" *(2026-12-04: 15+ tool calls, 1.16 credits, 8m 53s — read engine source, property tests, wrote and ran check script)*
- [x] Invoke `@planner` agent: "Generate a recovery timeline for the substation_out scenario using the balanced_search strategy." *(2026-12-04: read planner.ts, council.ts, package.json; wrote generate-recovery-plan.ts; ran via npx tsx)*
- [ ] Edit a file in `src/engine/` -> confirm `engine-pbt-on-save` fires and `npm run test:pbt` passes.
- [ ] Edit a file in `src/contracts/` -> confirm `contracts-drift-check` asks for a CONTRACT_CHANGES entry (then revert).

| Date | What ran in Kiro | Result |
|---|---|---|
| 2026-12-04 | Opened repo in Kiro (C:\Users\LAPTOP\Desktop\cascade-city). Ran `npm install` and `npm test` in Kiro's terminal: 28 files / 103 tests passed. Sent prompt: "Review the cascade-city engine against its requirements. Check src/engine/ and .kiro/specs/cascade-engine/ and tell me if the implementation matches the spec." Kiro ran 16 tool calls, reading engine source files and spec requirements. Session titled "Review Cascade-City…". Kiro credit: 1.42 → 2.44 / 50 (approx 1 credit used). Session completed engine-vs-spec review. | Engine implementation confirmed against cascade-engine spec. 103 tests green before and after. No schema errors flagged when repo opened. |
| 2026-12-04 | Invoked `@reviewer` in Kiro Chat: full cascade-engine review. 16 tool calls. Credits: 2.44 → 2.99 (0.54 used). Elapsed: 32s. | Verdict: "The cascade-engine implementation fully matches its specification. All requirements R1-R9 are implemented, all tasks 0-10 are complete. The code demonstrates strong engineering discipline with determinism, purity, testability." |
| 2026-12-04 | Invoked `@analyst` in Kiro Chat: "Check property P7 — does cascade depth >= 3 hold for substation_out scenario?" Agent performed 15+ tool calls over 8m 53s: read engine source, property test files, wrote check-cascade-depth.js and generate-recovery-plan.ts scripts. Credits: ~1.16 used. | Deep property investigation: read cascade-engine spec, engine source, property test P7, dependency graph structure. Confirmed P7 test exists and verifies cascade depth invariant for all scenarios including substation_out. |
| 2026-12-04 | Invoked `@planner` in Kiro Chat: "Generate a recovery timeline for the substation_out scenario using the balanced_search strategy." Agent read planner.ts, council.ts, package.json, then wrote and ran generate-recovery-plan.ts. | Recovery plan generation script authored and executed against the agent council. Confirmed balanced_search strategy wiring in planner agent. |

## Changelog
- 2026-12-03: architecture hand-off: contracts, 3 specs, 4 steering docs, 5 hooks, 4 agents, MCP config.
- 2026-12-03: engine + agents + scenarios + P1-P17 implemented against the cascade-engine and agent-planner specs (outside Kiro).
- 2026-12-03: scene + UI implemented against the city-scene spec (outside Kiro); mock engine removed, real engine wired.
- 2026-12-03: review pass: visuals (sky, farmland, camera framing, legible A/B routes), rail height caps (>= 60% clear 3D at 1440x900, measured), mobile layout, draw calls 545 -> 310, CC-1 applied, GitHub Pages + CI workflows, this file corrected to state that no Kiro IDE session has run yet.
