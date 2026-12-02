---
inclusion: always
---
# Product: CASCADE//CITY

**What:** An interactive 3D synthetic city. Switch off one piece of infrastructure, watch the chain reaction (power -> water pumps -> water towers -> districts; hospital generators drain; telecom batteries die; traffic signals go dark and slow repair crews). Then a council of four deterministic agents (Analyst, Planner, Verifier, Reviewer) proposes recovery plans, every plan is re-simulated and verified before it is shown, and the user compares two plans on measurable outcomes.

**Why:** People rarely see how interdependent city systems are. The tool teaches systems and trade-off thinking: "fix the biggest thing first" is often not the best plan.

**Audience:** Global learners, students, civic-minded people, educators, emergency-management trainees. The city is generic; no country-specific places, names or data.

## Non-negotiable product rules
1. **Illustrative, not a prediction.** The `DISCLAIMER` chip is always visible. Copy never says "will happen", "forecast", or implies real-world accuracy. Prefer "in this simulation".
2. **No unverified plan is ever shown as an option.** Rejected plans may be listed only as rejected, with the violated rule ids.
3. **Determinism and shareability.** Every view is reproducible from the URL (seed + scenario + tick + plan ids).
4. **Honesty about AI.** The agents are deterministic algorithms (search + rules). Do not call them LLMs. Optional BYO-key narration is off by default and only rephrases.
5. **Brief over long.** On screen and in the README, people should grasp it in seconds: one-line labels, numbers with units, no feature walls.

## Judging criteria we optimise for (20% each)
Potential impact, technological implementation, design, innovation, presentation. The demo storyboard is in `HANDOFF.md`.
