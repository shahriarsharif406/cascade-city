/**
 * CONTRACT - Discrete time model. FROZEN.
 * One tick = 15 simulated minutes. Tick 0 is the moment initial failures occur.
 */
export const TICK_MINUTES = 15;
export const TICKS_PER_HOUR = 60 / TICK_MINUTES; // 4
export const TICK_HOURS = TICK_MINUTES / 60; // 0.25

export const DEFAULT_HORIZON_HOURS = 48;
export const MAX_HORIZON_HOURS = 96;

/** Crew travel speed in world units per tick (1 unit ~ 10 m; 60 units/tick ~ 2.4 km/h-equivalent city crawl, tuned for drama). */
export const CREW_SPEED_UNITS_PER_TICK = 60;
/** Travel time multiplier when the TARGET node has an unmet road (soft) group at dispatch time. */
export const ROAD_DARK_TRAVEL_MULTIPLIER = 2;
/** On-site work duration for non-repair actions. */
export const REFUEL_TICKS = 2;
export const DEPLOY_GENERATOR_TICKS = 4;
/** Hours of autonomy a mobile generator provides when deployed. */
export const MOBILE_GENERATOR_HOURS = 24;

export function hoursToTicks(h: number): number {
  return Math.round(h * TICKS_PER_HOUR);
}
export function ticksToHours(t: number): number {
  return t * TICK_HOURS;
}
/** "HH:MM" elapsed clock label for tick t, e.g. tick 6 -> "01:30". */
export function formatTickClock(t: number): string {
  const mins = Math.max(0, Math.floor(t)) * TICK_MINUTES;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}
