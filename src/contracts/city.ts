/**
 * CONTRACT - City graph model. FROZEN: do not edit; propose changes in CONTRACT_CHANGES.md.
 *
 * A city is a directed acyclic dependency graph of infrastructure nodes.
 * Edges are "consumer depends-on provider" for one resource type, grouped as
 * CNF: ALL requirement groups of a node must hold (AND), and a group holds when
 * ANY of its providers is functional (OR).
 */

/** Stable, human-readable id: `${KIND_META[kind].prefix}-${NN}` e.g. "sub-03", "hsp-01". */
export type NodeId = string;

/** Compact set of 10 node kinds. */
export type NodeKind =
  | 'power_plant'
  | 'substation'
  | 'water_plant'
  | 'pump_station'
  | 'water_tower'
  | 'hospital'
  | 'telecom_tower'
  | 'traffic_signals'
  | 'fire_station'
  | 'district';

export const NODE_KINDS: readonly NodeKind[] = [
  'power_plant',
  'substation',
  'water_plant',
  'pump_station',
  'water_tower',
  'hospital',
  'telecom_tower',
  'traffic_signals',
  'fire_station',
  'district',
] as const;

/**
 * Resource carried by a dependency edge.
 * `road` is a SOFT resource: an unmet road group never changes a node's status;
 * it only multiplies crew travel time to that node (see ROAD_DARK_TRAVEL_MULTIPLIER).
 * All other resources are HARD.
 */
export type ResourceType = 'power' | 'water' | 'telecom' | 'road';
export const RESOURCE_TYPES: readonly ResourceType[] = ['power', 'water', 'telecom', 'road'] as const;
export const SOFT_RESOURCES: readonly ResourceType[] = ['road'] as const;
export function isHardResource(r: ResourceType): boolean {
  return !SOFT_RESOURCES.includes(r);
}

/** World position on the ground plane (y is up in the 3D scene). 1 unit ~ 10 m. */
export interface Vec2 {
  readonly x: number;
  readonly z: number;
}

/** One OR-group: satisfied when ANY provider is functional (operational | on_backup). */
export interface RequirementGroup {
  readonly resource: ResourceType;
  /** Non-empty, sorted ascending (lexicographic), each provider must `provide` this resource. */
  readonly anyOf: readonly NodeId[];
}

export type BackupKind = 'generator' | 'battery' | 'reservoir';

/** Built-in backup that substitutes ONE hard resource for a limited number of hours. */
export interface BackupSpec {
  readonly kind: BackupKind;
  /** Hard resource this backup substitutes. generator/battery -> 'power', reservoir -> 'water'. */
  readonly covers: Exclude<ResourceType, 'road'>;
  /** Full capacity in hours of autonomy (> 0). */
  readonly capacityHours: number;
}

export type CrewSkill = 'electrical' | 'water' | 'telecom' | 'general';
export const CREW_SKILLS: readonly CrewSkill[] = ['electrical', 'water', 'telecom', 'general'] as const;

export interface RepairSpec {
  /** Repair duration once a crew is on site, in ticks (>= 1). */
  readonly ticks: number;
  /** Cost units charged against Scenario.resources.budget when the repair STARTS. */
  readonly cost: number;
  /** Crew skill required. A crew may repair if crew.skill === skill OR skill === 'general'. */
  readonly skill: CrewSkill;
}

export interface CityNode {
  readonly id: NodeId;
  readonly kind: NodeKind;
  /** Short display name, e.g. "North Substation", "Harbor District". Deterministic from seed. */
  readonly name: string;
  readonly position: Vec2;
  /** Ground footprint radius in world units (for scene layout / picking). */
  readonly footprint: number;
  /** Residents served when functional. > 0 only for districts, 0 otherwise. */
  readonly population: number;
  /** ICU beds. > 0 only for hospitals, 0 otherwise. */
  readonly icuBeds: number;
  /** Informational nominal capacity (MW, m3/h, subscribers...). Not used by the flow model. */
  readonly capacity: number;
  /** Resources this node provides to dependants (from KIND_META). */
  readonly provides: readonly ResourceType[];
  /** CNF requirements: AND over groups, OR within a group. Empty for sources (power_plant). */
  readonly requires: readonly RequirementGroup[];
  /** Built-in backups (at most one per covered resource). */
  readonly backups: readonly BackupSpec[];
  readonly repair: RepairSpec;
}

export type CitySize = 'small' | 'medium' | 'large';

export interface CityGraph {
  /** Generator schema version (bump if generation semantics change). */
  readonly version: 1;
  readonly seed: number;
  readonly size: CitySize;
  /** Half-width of the square world: all positions satisfy |x|,|z| <= extent. */
  readonly extent: number;
  /** Nodes sorted by (KIND_META.rank asc, id asc). This is a valid topological order. */
  readonly nodes: readonly CityNode[];
  /** Crew depot (service yard) where every crew starts. */
  readonly depot: Vec2;
  /** Decorative/natural features for the scene. Engine ignores them. */
  readonly terrain: TerrainSpec;
}

/** Scenery description so the scene can render deterministic natural surroundings. */
export interface TerrainSpec {
  /** River or coastline polyline (world units), may be empty. */
  readonly water: readonly Vec2[];
  readonly waterWidth: number;
  /** Park / forest areas as circles; scene scatters trees inside with the city seed. */
  readonly parks: readonly { readonly center: Vec2; readonly radius: number }[];
  /** Main road polylines connecting districts (visual only). */
  readonly roads: readonly (readonly Vec2[])[];
}

export interface KindMeta {
  readonly label: string;
  /** Id prefix, 3 letters. */
  readonly prefix: string;
  /**
   * Layer rank. INVARIANT: for every hard or soft edge, rank(provider) < rank(consumer).
   * This makes every generated city a DAG and bounds cascade depth by MAX_KIND_RANK.
   */
  readonly rank: number;
  readonly provides: readonly ResourceType[];
  readonly defaultSkill: CrewSkill;
}

export const KIND_META: Readonly<Record<NodeKind, KindMeta>> = {
  power_plant: { label: 'Power Plant', prefix: 'ppl', rank: 0, provides: ['power'], defaultSkill: 'electrical' },
  substation: { label: 'Substation', prefix: 'sub', rank: 1, provides: ['power'], defaultSkill: 'electrical' },
  telecom_tower: { label: 'Telecom Tower', prefix: 'tel', rank: 2, provides: ['telecom'], defaultSkill: 'telecom' },
  traffic_signals: { label: 'Traffic Signals', prefix: 'trf', rank: 2, provides: ['road'], defaultSkill: 'general' },
  water_plant: { label: 'Water Treatment', prefix: 'wtp', rank: 2, provides: ['water'], defaultSkill: 'water' },
  pump_station: { label: 'Pump Station', prefix: 'pmp', rank: 3, provides: ['water'], defaultSkill: 'water' },
  water_tower: { label: 'Water Tower', prefix: 'wtr', rank: 4, provides: ['water'], defaultSkill: 'water' },
  hospital: { label: 'Hospital', prefix: 'hsp', rank: 5, provides: [], defaultSkill: 'general' },
  fire_station: { label: 'Fire Station', prefix: 'fir', rank: 5, provides: [], defaultSkill: 'general' },
  district: { label: 'District', prefix: 'dst', rank: 5, provides: [], defaultSkill: 'general' },
};

/** Upper bound for any dependency chain length (edges) and hence cascade depth. */
export const MAX_KIND_RANK = 5;

/** Node counts per size. Generators MUST produce exactly these counts. */
export const CITY_SIZE_SPEC: Readonly<Record<CitySize, { extent: number; counts: Readonly<Record<NodeKind, number>> }>> = {
  small: {
    extent: 130,
    counts: { power_plant: 1, substation: 3, telecom_tower: 3, traffic_signals: 4, water_plant: 1, pump_station: 2, water_tower: 2, hospital: 1, fire_station: 1, district: 6 },
  },
  medium: {
    extent: 200,
    counts: { power_plant: 2, substation: 6, telecom_tower: 6, traffic_signals: 8, water_plant: 1, pump_station: 4, water_tower: 4, hospital: 3, fire_station: 3, district: 16 },
  },
  large: {
    extent: 260,
    counts: { power_plant: 3, substation: 9, telecom_tower: 9, traffic_signals: 12, water_plant: 2, pump_station: 6, water_tower: 6, hospital: 4, fire_station: 4, district: 24 },
  },
};

export function nodeCountFor(size: CitySize): number {
  return Object.values(CITY_SIZE_SPEC[size].counts).reduce((a, b) => a + b, 0);
}

/** Format a node id from kind and 1-based index, zero-padded to 2 digits. */
export function makeNodeId(kind: NodeKind, index1: number): NodeId {
  return `${KIND_META[kind].prefix}-${String(index1).padStart(2, '0')}`;
}

/** Issues reported by EngineAPI.validateCity (empty array = valid). */
export interface CityValidationIssue {
  readonly code:
    | 'DUPLICATE_ID'
    | 'UNKNOWN_PROVIDER'
    | 'PROVIDER_LACKS_RESOURCE'
    | 'RANK_VIOLATION'
    | 'EMPTY_GROUP'
    | 'UNSORTED_GROUP'
    | 'OUT_OF_BOUNDS'
    | 'BAD_COUNTS'
    | 'BAD_BACKUP'
    | 'MISSING_ESSENTIAL_DEPENDENCY'
    | 'NODES_NOT_TOPO_SORTED';
  readonly nodeId: NodeId | null;
  readonly message: string;
}
