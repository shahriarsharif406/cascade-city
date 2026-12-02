/**
 * Curated demo scenarios - OWNER: Coder A.
 * All presets share the default seed and medium city, so switching presets keeps the same skyline.
 * Node ids must exist in generateCity(seed, size); tests/unit/scenarios.test.ts asserts that AND that the
 * hero still behaves like a hero (it fails loudly if the generator changes the topology).
 */
import { crewsFromSkills, defaultScenario, normalizeScenario, type Scenario, type ScenarioPreset } from '../contracts';

/** The hero substation of the default medium city: powers a pump, the single-fed hospital and 3 telecom towers. */
export const HERO_SUBSTATION_ID = 'sub-04';

const base = defaultScenario();
const make = (patch: Partial<Scenario>): Scenario => normalizeScenario({ ...base, ...patch });

export const PRESETS: readonly ScenarioPreset[] = [
  {
    id: 'calm',
    title: 'Calm city',
    blurb: 'Nothing has failed yet. Flip any switch to start a cascade.',
    scenario: base,
  },
  {
    id: 'substation_out',
    title: 'Substation out (hero)',
    blurb: 'One substation trips: a pump stops, the hospital falls back on its generator and three telecom towers drop to battery. Crews roll after a 6 h response delay.',
    scenario: make({
      initialFailures: [HERO_SUBSTATION_ID],
      crews: crewsFromSkills(['electrical', 'water', 'telecom']),
      resources: { budget: 1200, mobileGenerators: 2, fuelUnits: 2 },
      planStartTick: 24,
    }),
  },
  {
    id: 'telecom_blackout',
    title: 'Telecom blackout',
    blurb: 'Five of six telecom towers fail; every fire station loses its link. Little power or water is lost, so this is a quiet case for the planner.',
    scenario: make({
      initialFailures: ['tel-01', 'tel-02', 'tel-03', 'tel-05', 'tel-06'],
      crews: crewsFromSkills(['telecom', 'telecom', 'electrical', 'general']),
      planStartTick: 8,
    }),
  },
  {
    id: 'double_hit',
    title: 'Double hit',
    blurb: 'The hero substation and the water treatment plant fail together; the city loses power and water at once.',
    scenario: make({
      initialFailures: [HERO_SUBSTATION_ID, 'wtp-01'],
      crews: crewsFromSkills(['electrical', 'electrical', 'water', 'telecom']),
      resources: { budget: 1200, mobileGenerators: 2, fuelUnits: 2 },
      planStartTick: 8,
    }),
  },
];
