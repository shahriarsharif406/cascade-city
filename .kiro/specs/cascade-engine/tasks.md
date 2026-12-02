# Tasks: Cascade Engine (Coder A)

Order matters: each task leaves `npm run typecheck && npm test` green.

- [x] 0. Contracts, PRNG, link helpers, P6 property test (architect) - _R7.1_
- [x] 1. `graph.ts`: indexes, `downstreamOf`, `longestDependencyPath` + unit tests on a hand-built 6-node fixture (`tests/support/fixtures.ts`) - _R2, P7_
- [x] 2. `validate.ts`: every `CityValidationIssue` code with one failing fixture each - _R1.3-R1.7_
- [x] 3. `generate.ts`: layout, wiring, backups, repair specs, names, terrain - _R1.1-R1.8_
  - [x] 3.1 P8 property: generated cities valid for random seeds x sizes
  - [x] 3.2 P3a property: generation deterministic
- [x] 4. `simulation.ts` core: steps 1 and 3 of the tick algorithm (no crews yet), frames, events - _R2, R3_
  - [x] 4.1 P1 requirement soundness
  - [x] 4.2 P4 backup monotonicity
  - [x] 4.3 P7 cascade depth bound
  - [x] 4.4 P11 quiet city
- [x] 5. Crews: step 2 (arrival, completion, dispatch), ledger, `action_skipped` - _R4_
  - [x] 5.1 P2 no spontaneous healing
  - [x] 5.2 unit: travel ticks incl. road-dark multiplier on a fixture
- [x] 6. `metrics.ts` + `getMetrics` - _R5_
  - [x] 6.1 P10 metric consistency
- [x] 7. Snapshots, `restore`, log replay - _R6_
  - [x] 7.1 P3b determinism with random action logs
  - [x] 7.2 P12 snapshot JSON round-trip
- [x] 8. `plans.ts`: `evaluatePlan`, `evaluateBaseline`, static rules R1-R9, R10 from skips, `comparePlans` - _R8_
  - [x] 8.1 P9 monotone benefit (expected property)
- [x] 9. Perf check: `tests/unit/perf.test.ts` medium city 48 h < 15 ms median of 20 runs (skip on CI if flaky) - _R9_
- [x] 10. `src/scenarios/index.ts` presets: `calm`, `substation_out` (hero demo: one substation feeding a pump + hospital), `telecom_blackout`, `double_hit`; unit test that every preset id exists in its city - _R7.2_
