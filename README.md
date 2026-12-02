# CASCADE//CITY

**Switch off one substation. Watch a city fall like dominoes. Then let four agents argue about how to bring it back, and see the proof.**

- An interactive 3D city where power, water, telecom, traffic and hospitals depend on each other.
- Flip a switch and watch the cascade: pumps stop, water towers drain, hospital generators count down, telecom batteries die, dark traffic signals slow repair crews.
- Analyst, Planner, Verifier and Reviewer agents propose recovery plans. **Every plan is re-simulated and verified before you see it.**
- Compare two plans side by side: people served, ICU bed-hours lost, outage-hours. Scrub the replay. Share the exact scenario by URL.

> Illustrative simulation of a synthetic city. Not a prediction or an operational tool.

**Live demo:** https://YOUR-GITHUB-USER.github.io/cascade-city/ _(placeholder: replace after the first Pages deploy)_
**Demo video:** _(placeholder: YouTube link)_

![City reveal](screenshots/01_reveal.png)

## Try it in 60 seconds
Press the number keys (or the 1-6 buttons top-left), one beat at a time:

| Key | Beat |
|---|---|
| `1` | City reveal (orbit-in) |
| `2` | Select the hero substation; press `2` again to switch it off |
| `3` | Watch the cascade wave at 4x |
| `4` | Convene the agent council: Analyst -> Planner -> Verifier -> Reviewer |
| `5` | Compare "Most people first" (A, cyan) vs "Hospitals first" (B, coral) |
| `6` | Replay the recovery; drag the scrubber; `S` copies a share link that restores the exact state |

Other keys: `Space` play/pause, arrows scrub, `L` dependency links, `H` hide panels, `Esc` close.

## Install and run
Requires Node.js 20+.
```bash
npm ci               # or npm install
npm run dev          # http://localhost:5173
npm test             # unit + property tests (vitest + fast-check)
npm run test:pbt     # property-based tests only; FC_RUNS=1000 npm run test:pbt for the full proof run
npm run typecheck
npm run build        # static site in dist/
npm run preview      # serve the built site
```
Deploy: `.github/workflows/pages.yml` builds with `VITE_BASE=/cascade-city/` and publishes to GitHub Pages on every push to `main` (enable Pages -> Source: GitHub Actions). `.github/workflows/ci.yml` runs typecheck, tests and build on pushes and PRs. Vercel also works with default settings (`npm run build`, output `dist`).

Debug overlay: add `?debug=1` to the URL for a small fps / draw-call / triangle probe. `?q=low|medium|high` forces a graphics tier.

## How it works
```mermaid
flowchart LR
  URL[Share link<br/>seed + scenario] --> C[Controller]
  C -->|generateCity / evaluateBaseline| E[Engine<br/>deterministic DAG sim]
  C -->|deliberate| A[Agent council]
  A --> AN[Analyst] --> PL[Planner<br/>beam search]
  PL -->|plan + claimed metrics| VE[Verifier<br/>re-simulates, 12 rules]
  VE -->|verified only| RV[Reviewer<br/>Pareto + trade-offs]
  VE -.->|evaluatePlan| E
  C -->|frames, events, routes| S[Three.js scene]
  C --> UI[Rails: agent log, plans, compare, timeline]
  T[fast-check properties P1..P20] -.proves.-> E
  T -.proves.-> A
```

- **Engine:** 15-minute ticks over a layered dependency graph (AND of OR requirement groups), with generators, batteries and water reservoirs that buy time, and skill-limited repair crews with budget, fuel and mobile generators.
- **Agents:** deterministic TypeScript modules (heuristics + beam search + rule checks). They exchange typed messages you can read in the agent log.
- **Rigor:** engine invariants (no spontaneous healing, backups only drain, determinism, bounded cascade depth, verified plans reproduce their claims...) are checked by property-based tests.

## Honest notes
- **The agents are deterministic algorithms, not LLMs.** Analyst, Planner, Verifier and Reviewer are plain TypeScript (heuristics, beam search, 12 rule checks, Pareto ranking). No LLM, no API key, no network calls are needed or made. Same seed + scenario -> same messages, same plans, same verdicts. (A developer-only `NarrationProvider` interface exists in `src/agents/narration.ts`; it is not wired into the UI and could never change a plan or verdict.)
- **The city is synthetic.** It is procedurally generated from a seed; names and numbers are invented. The model is binary (a facility works or it doesn't) with backups, crews, budget and fuel; there is no load flow, water pressure or traffic simulation.
- **Illustrative, not a prediction.** Outputs are consequences of this toy model only. It is a teaching tool for interdependence and trade-off thinking, not an operational or planning tool.
- **Not a new idea.** Infrastructure-interdependency and cascading-failure simulators have existed for years in research and teaching; this project is inspired by that work. What we tried to add is the presentation: a playable 3D city, plans that are re-simulated and verified before you see them, and property-based tests as the proof.
- **The "rejected plan" is deliberate.** The Planner always submits one intentionally unconstrained "red team" draft so you can watch the Verifier reject it with a rule id; honest plans respect constraints and would otherwise never be rejected.
- **Performance claims are limited.** We measured draw calls and triangles (below) in headless Chromium with SwiftShader (software rendering). Software rendering cannot tell you real frame rates on a laptop GPU, so we do not claim a specific fps on integrated graphics; the app lowers its quality tier automatically if the frame rate stays low.

## Performance (measured)
Medium-size city (53 facilities), hero outage running, 1440x900, counters from `renderer.info` via `?debug=1`:

| Tier | Draw calls | Triangles | Notes |
|---|---|---|---|
| high | 310 | ~1.13 M | full tessellation, 2048 shadow map |
| medium (default) | 310 | ~0.58 M | trees and node models at reduced tessellation, 200x200 ground |
| low | 310 | ~0.38 M | no shadows, pixel ratio 1, faceted trees |

Before optimisation the same scene used 545 draw calls and ~0.90 M (medium) / ~0.68 M (low) triangles. Static parts of all facility models are merged into one mesh per shared material; trees, district buildings and traffic are instanced.

## Built with Kiro
Specs, steering, hooks and custom-agent configs are in [`/.kiro`](./.kiro); property-based tests in `tests/property/`. [KIRO_USAGE.md](./KIRO_USAGE.md) says exactly what was authored in Kiro's formats and what has been exercised inside the Kiro IDE.

## Screenshots
| | |
|---|---|
| ![Flip the switch](screenshots/02_flip_switch.png) | ![Cascade](screenshots/03_cascade_wave.png) |
| ![Districts going dark](screenshots/04_districts_dark_closeup.png) | ![Agent council and verified plans](screenshots/05_council_plans.png) |
| ![Compare plan A vs B](screenshots/06_compare.png) | ![Replay](screenshots/07_replay.png) |

## License
MIT, see [LICENSE](./LICENSE).
