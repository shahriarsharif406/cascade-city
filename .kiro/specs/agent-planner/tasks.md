# Tasks: Agent Council (Coder A, after engine task 8)

- [x] 1. `analyst.ts` + unit test on the `substation_out` preset (critical list ordering) - _R1_
- [x] 2. `planner.ts` heuristics: baseline, greedy_people, hospital_first, shortest_repair_first; shared crew-assignment helper - _R2.1, R2.2, R2.4, R2.5_
- [x] 3. `planner.ts` balanced beam search with evaluation budget - _R2.3_
  - [x] 3.1 P17 search no worse than seeds
- [x] 4. `verifier.ts` rules R11, R12 on top of engine violations - _R3_
  - [x] 4.1 P5 verified => reproducible
  - [x] 4.2 P14 verifier rejects each mutation class
- [x] 5. `reviewer.ts` ranking, Pareto front, trade-off sentences with numbers - _R4_
  - [x] 5.1 P16 reviewer soundness
- [x] 6. `council.ts` generator, message ids/ts, notes with `refs` - _R5.1, R5.2_
  - [x] 6.1 P13 only verified plans surface
  - [x] 6.2 P15 council determinism
- [x] 7. Perf unit test: medium deliberation < 1.5 s - _R5.3_
- [x] 8. `narration.ts`: keep `nullNarration` default; optional BYO-key provider behind a settings flag, never called in tests - _R6_
