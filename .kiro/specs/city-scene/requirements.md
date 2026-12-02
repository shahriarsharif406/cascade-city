# Requirements: City Scene and UI

Feature owner: Coder B. Contract: `src/contracts/scene-api.ts`, `src/contracts/bus.ts`.
Style rules: `.kiro/steering/design-style.md` (always read before scene/UI work).

## R1 City reveal
1. WHEN the app boots THE SYSTEM SHALL render the generated city with sky, sun, water, trees, roads and the crew depot within 2 s on a 2020-class laptop.
2. WHEN the first frame is ready THE SYSTEM SHALL play the `reveal` camera shot (orbit-in, <= 6 s) unless reduced motion is on.
3. THE SYSTEM SHALL give each node kind a distinct, recognisable, well-proportioned 3D silhouette (e.g. lattice telecom mast, cooling towers, water tower tank on legs, hospital with helipad cross, transformer yard).

## R2 State display
1. WHEN `applyFrame` is called THE SYSTEM SHALL show every node's visual state per `visualStateOf` with the palette tokens (operational, on_backup, backup_low, down_dependency, failed, repairing).
2. WHILE a node is on backup THE SYSTEM SHALL show a small ring gauge with `backupFraction`.
3. WHILE a district is not functional THE SYSTEM SHALL dim its window lights and street lamps.
4. WHILE crews travel or work THE SYSTEM SHALL show crew vehicles moving along `from -> to` with progress.

## R3 Cascade animation
1. WHEN a `failure` event plays THE SYSTEM SHALL show a shockwave ring and a short camera shake (skipped with reduced motion).
2. WHEN a `cascade_failure` event plays THE SYSTEM SHALL animate an energy pulse travelling along the edge from cause to node, delayed by `depth * CASCADE_STAGGER_MS`, so the wave is readable.
3. WHEN `repair_completed` or `restored` plays THE SYSTEM SHALL show a brief sparkle and light-up.

## R4 Interaction
1. WHEN the user clicks a node THE SYSTEM SHALL emit `node:click`; the info chip SHALL offer a "switch off / restore" toggle that emits `node:toggle`.
2. WHEN `focusNode(id)` is called THE SYSTEM SHALL ease the camera to frame the node without hiding it behind UI.
3. THE SYSTEM SHALL support orbit, zoom and pan with sane limits (no going below ground, no losing the city).

## R5 Overlays (small, never covering the city)
1. THE SYSTEM SHALL place UI only in: a left rail (<= 300 px, collapsible: agent log), a right rail (<= 300 px, collapsible: plans / compare), a bottom timeline strip (<= 72 px), and small chips (brand, disclaimer, KPIs).
2. THE SYSTEM SHALL keep at least 60% of the viewport area free of overlays at 1440x900 and above, and collapse rails to icons below 1100 px width.
3. THE SYSTEM SHALL always show the disclaimer chip (`DISCLAIMER`).

## R6 Timeline and replay
1. WHEN the user drags the scrubber THE SYSTEM SHALL call `setTimeline(tick, frame)` and update KPIs without replaying event animations.
2. WHEN playback runs THE SYSTEM SHALL step frames at speed 1/2/4/8 and play the events of each displayed tick.
3. THE SYSTEM SHALL write the current link state (scenario, tick, plan, compare) to the URL with `history.replaceState`.

## R7 Agents and plans UI
1. WHEN agent messages arrive THE SYSTEM SHALL append them to the agent log with role colour and highlight `refs` in the scene.
2. THE SYSTEM SHALL show only verified plans as selectable, each with a "Verified - N rules, T ticks re-simulated" badge, and list rejected plans collapsed with their violated rule ids.
3. WHEN two plans are chosen for compare THE SYSTEM SHALL show both crew routes (A cyan, B coral), a two-line people-served chart and the metric delta table, and allow toggling which timeline the scene shows.

## R8 Quality and accessibility
1. THE SYSTEM SHALL hold >= 50 fps at 1080p on integrated graphics in `medium` quality (instancing for trees/windows, shadow map <= 2048).
2. THE SYSTEM SHALL honour `prefers-reduced-motion` and provide keyboard access to play/pause (Space), scrub (arrow keys) and rails.
3. THE SYSTEM SHALL meet WCAG AA contrast for text on glass panels.
