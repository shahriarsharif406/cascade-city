/**
 * CONTRACT - Scenario + shareable URL state. FROZEN.
 * A Scenario + an ordered action log fully determines a simulation (property P3).
 */
import type { CitySize, CrewSkill, NodeId } from './city';
import { CREW_SKILLS } from './city';
import { DEFAULT_HORIZON_HOURS, MAX_HORIZON_HOURS, TICKS_PER_HOUR } from './time';

export type CrewId = string; // "crew-1", "crew-2", ... (1-based, from scenario order)

export interface CrewSpec {
  readonly id: CrewId;
  readonly skill: CrewSkill;
}

export interface ScenarioResources {
  /** Cost units available for repairs (charged at repair start). */
  readonly budget: number;
  /** Mobile generators available for `deploy_generator` actions. */
  readonly mobileGenerators: number;
  /** Fuel deliveries available for `refuel` actions. */
  readonly fuelUnits: number;
}

export interface Scenario {
  readonly version: 1;
  /** uint32 seed for city generation AND any engine/agent tie-breaking randomness. */
  readonly seed: number;
  readonly citySize: CitySize;
  /** Nodes physically failed at tick 0 (sorted, unique). The "switch the user flips". */
  readonly initialFailures: readonly NodeId[];
  readonly crews: readonly CrewSpec[];
  readonly resources: ScenarioResources;
  readonly horizonHours: number;
  /** Tick at which plan actions may first dispatch crews (response delay). */
  readonly planStartTick: number;
}

export const SCENARIO_LIMITS = {
  maxCrews: 8,
  minCrews: 1,
  maxFailures: 12,
  maxBudget: 10_000,
  maxGenerators: 10,
  maxFuel: 20,
  minHorizonHours: 6,
  maxHorizonHours: MAX_HORIZON_HOURS,
} as const;

const SKILL_TO_CHAR: Record<CrewSkill, string> = { electrical: 'E', water: 'W', telecom: 'T', general: 'G' };
const CHAR_TO_SKILL: Record<string, CrewSkill> = { E: 'electrical', W: 'water', T: 'telecom', G: 'general' };
const SIZE_TO_CHAR: Record<CitySize, string> = { small: 's', medium: 'm', large: 'l' };
const CHAR_TO_SIZE: Record<string, CitySize> = { s: 'small', m: 'medium', l: 'large' };

export function crewsFromSkills(skills: readonly CrewSkill[]): CrewSpec[] {
  return skills.map((skill, i) => ({ id: `crew-${i + 1}`, skill }));
}

export function defaultScenario(seed = 20261031, citySize: CitySize = 'medium'): Scenario {
  return {
    version: 1,
    seed: seed >>> 0,
    citySize,
    initialFailures: [],
    crews: crewsFromSkills(['electrical', 'electrical', 'water', 'telecom']),
    resources: { budget: 1200, mobileGenerators: 2, fuelUnits: 4 },
    horizonHours: DEFAULT_HORIZON_HOURS,
    planStartTick: 4,
  };
}

/** Return a normalized copy: sorted unique failures, crew ids re-derived, numbers clamped to limits. */
export function normalizeScenario(s: Scenario): Scenario {
  const L = SCENARIO_LIMITS;
  const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, Math.floor(Number.isFinite(v) ? v : lo)));
  const failures = [...new Set(s.initialFailures)].sort().slice(0, L.maxFailures);
  const crews = crewsFromSkills(s.crews.map((c) => c.skill).slice(0, L.maxCrews));
  const horizonHours = clamp(s.horizonHours, L.minHorizonHours, L.maxHorizonHours);
  return {
    version: 1,
    seed: s.seed >>> 0,
    citySize: s.citySize,
    initialFailures: failures,
    crews: crews.length >= L.minCrews ? crews : crewsFromSkills(['general']),
    resources: {
      budget: clamp(s.resources.budget, 0, L.maxBudget),
      mobileGenerators: clamp(s.resources.mobileGenerators, 0, L.maxGenerators),
      fuelUnits: clamp(s.resources.fuelUnits, 0, L.maxFuel),
    },
    horizonHours,
    planStartTick: clamp(s.planStartTick, 0, horizonHours * TICKS_PER_HOUR - 1),
  };
}

/**
 * Everything a share link restores. Encoded as URL query params (readable, stable key order):
 *   v=1&seed=42&size=m&fail=sub-03,ppl-01&crews=EEWT&budget=1200&gen=2&fuel=4&h=48&start=4[&t=37][&plan=balanced][&cmp=balanced,hospital_first]
 */
export interface LinkState {
  readonly scenario: Scenario;
  /** Scrubber position. */
  readonly tick?: number;
  /** Strategy id of the plan in focus (see PlanStrategyId). */
  readonly plan?: string;
  /** Two strategy ids shown in compare mode. */
  readonly compare?: readonly [string, string];
}

/** Encode to a query string WITHOUT leading '?'. Pure. Scenario is normalized first. */
export function encodeLinkState(state: LinkState): string {
  const s = normalizeScenario(state.scenario);
  const p = new URLSearchParams();
  p.set('v', '1');
  p.set('seed', String(s.seed));
  p.set('size', SIZE_TO_CHAR[s.citySize]);
  if (s.initialFailures.length) p.set('fail', s.initialFailures.join(','));
  p.set('crews', s.crews.map((c) => SKILL_TO_CHAR[c.skill]).join(''));
  p.set('budget', String(s.resources.budget));
  p.set('gen', String(s.resources.mobileGenerators));
  p.set('fuel', String(s.resources.fuelUnits));
  p.set('h', String(s.horizonHours));
  p.set('start', String(s.planStartTick));
  if (state.tick !== undefined) p.set('t', String(Math.max(0, Math.floor(state.tick))));
  if (state.plan) p.set('plan', state.plan);
  if (state.compare) p.set('cmp', `${state.compare[0]},${state.compare[1]}`);
  return p.toString();
}

export type DecodeResult<T> = { readonly ok: true; readonly value: T; readonly warnings: readonly string[] } | { readonly ok: false; readonly errors: readonly string[] };

const NODE_ID_RE = /^[a-z]{3}-\d{2}$/;
const STRATEGY_RE = /^[a-z_]{1,32}$/;

/**
 * Decode a query string (with or without leading '?'). Missing fields fall back to defaultScenario().
 * Unknown/malformed fields produce warnings and are dropped; an unparseable seed or version is an error.
 * Node ids are only syntax-checked here; EngineAPI validates them against the city.
 */
export function decodeLinkState(query: string): DecodeResult<LinkState> {
  const p = new URLSearchParams(query.startsWith('?') ? query.slice(1) : query);
  const errors: string[] = [];
  const warnings: string[] = [];
  const v = p.get('v');
  if (v !== null && v !== '1') errors.push(`unsupported version "${v}"`);
  const base = defaultScenario();
  const int = (key: string, fallback: number): number => {
    const raw = p.get(key);
    if (raw === null) return fallback;
    if (!/^\d+$/.test(raw)) {
      warnings.push(`ignored non-integer ${key}="${raw}"`);
      return fallback;
    }
    return Number(raw);
  };
  let seed = base.seed;
  const rawSeed = p.get('seed');
  if (rawSeed !== null) {
    if (/^\d{1,10}$/.test(rawSeed) && Number(rawSeed) <= 0xffffffff) seed = Number(rawSeed);
    else errors.push(`invalid seed "${rawSeed}"`);
  }
  const sizeRaw = p.get('size');
  const citySize = sizeRaw === null ? base.citySize : CHAR_TO_SIZE[sizeRaw];
  if (citySize === undefined) errors.push(`invalid size "${sizeRaw}"`);
  const fail = (p.get('fail') ?? '')
    .split(',')
    .map((x) => x.trim())
    .filter((x) => x.length > 0);
  const failures = fail.filter((id) => {
    const ok = NODE_ID_RE.test(id);
    if (!ok) warnings.push(`ignored malformed node id "${id}"`);
    return ok;
  });
  const crewsRaw = p.get('crews');
  let skills: CrewSkill[] = base.crews.map((c) => c.skill);
  if (crewsRaw !== null) {
    const parsed = [...crewsRaw.toUpperCase()].map((ch) => CHAR_TO_SKILL[ch]);
    if (parsed.length === 0 || parsed.some((x) => x === undefined)) warnings.push(`ignored malformed crews "${crewsRaw}"`);
    else skills = parsed as CrewSkill[];
  }
  const plan = p.get('plan') ?? undefined;
  if (plan !== undefined && !STRATEGY_RE.test(plan)) warnings.push(`ignored malformed plan "${plan}"`);
  const cmpRaw = p.get('cmp');
  let compare: readonly [string, string] | undefined;
  if (cmpRaw !== null) {
    const parts = cmpRaw.split(',');
    if (parts.length === 2 && parts.every((x) => STRATEGY_RE.test(x))) compare = [parts[0]!, parts[1]!];
    else warnings.push(`ignored malformed cmp "${cmpRaw}"`);
  }
  if (errors.length > 0 || citySize === undefined) return { ok: false, errors };
  const scenario = normalizeScenario({
    version: 1,
    seed,
    citySize,
    initialFailures: failures,
    crews: crewsFromSkills(skills),
    resources: {
      budget: int('budget', base.resources.budget),
      mobileGenerators: int('gen', base.resources.mobileGenerators),
      fuelUnits: int('fuel', base.resources.fuelUnits),
    },
    horizonHours: int('h', base.horizonHours),
    planStartTick: int('start', base.planStartTick),
  });
  const tRaw = p.get('t');
  const tick = tRaw !== null && /^\d+$/.test(tRaw) ? Number(tRaw) : undefined;
  const value: LinkState = {
    scenario,
    ...(tick !== undefined ? { tick } : {}),
    ...(plan !== undefined && STRATEGY_RE.test(plan) ? { plan } : {}),
    ...(compare ? { compare } : {}),
  };
  return { ok: true, value, warnings };
}

export const ALL_CREW_SKILLS = CREW_SKILLS;

/** Curated demo scenarios exported by src/scenarios (Coder A). Ids are URL-safe. */
export interface ScenarioPreset {
  readonly id: string;
  readonly title: string;
  /** One sentence shown in the UI preset chip tooltip. */
  readonly blurb: string;
  readonly scenario: Scenario;
}
