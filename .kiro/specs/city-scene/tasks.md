# Tasks: City Scene and UI (Coder B)

Until the engine lands, develop against `tests/support/fixtures.ts`-style mock frames or a local `src/ui/mockEngine.ts` (delete before submission).

- [x] 1. Renderer, sky (golden hour), lights, ground, resize, quality tiers - _R1.1, R8.1_
- [x] 2. Terrain water + parks + instanced vegetation (seeded) - _R1.1_
- [x] 3. Building builders for all 10 kinds + depot; `layout.ts` helpers - _R1.3_
  - [x] 3.1 P18 layout sanity, P19 one pickable per node
- [x] 4. Camera: OrbitControls limits, `playShot('reveal'|'overview'|'focus')`, `focusNode` - _R1.2, R4.2, R4.3_
- [x] 5. `applyFrame` / `setNodeVisualState`, backup ring gauges, district light dimming - _R2_
  - [x] 5.1 P20 applyFrame idempotent
- [x] 6. Dependency arcs + cascade pulses with depth stagger, shockwave, sparkles - _R3_
- [x] 7. Picking, hover outline, node chip with switch toggle - _R4.1_
- [x] 8. Controller: boot from URL, baseline timeline, playback, scrubber, link writing - _R6_
- [x] 9. Rails: agent log (paced), plans panel with verified badges, compare view (two-line chart + delta table), KPI chips, disclaimer - _R5, R7_
- [x] 10. Crew vehicles + plan route preview A/B - _R2.4, R7.3_
- [x] 11. Accessibility: reduced motion, keyboard, contrast pass - _R8.2, R8.3_
- [x] 12. Perf pass at 1080p, screenshot set for Devpost - _R8.1_
