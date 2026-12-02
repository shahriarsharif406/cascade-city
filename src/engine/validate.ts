/** City validation (spec: cascade-engine R1.3-R1.7, task 2). Returns [] for a valid city. */
import {
  CITY_SIZE_SPEC,
  KIND_META,
  NODE_KINDS,
  isHardResource,
  type CityGraph,
  type CityNode,
  type CityValidationIssue,
  type NodeId,
  type NodeKind,
  type ResourceType,
} from '../contracts';

type Code = CityValidationIssue['code'];

const BACKUP_COVERS: Record<string, ResourceType> = { generator: 'power', battery: 'power', reservoir: 'water' };

function hasHardGroup(n: CityNode, res: ResourceType): boolean {
  return n.requires.some((g) => g.resource === res && g.anyOf.length > 0);
}
function hasBackup(n: CityNode, kind: string): boolean {
  return n.backups.some((b) => b.kind === kind && b.capacityHours > 0);
}

/** Essential dependencies per kind (R1.4 plus the structural minimum for every other kind). */
function essentials(n: CityNode): string[] {
  const missing: string[] = [];
  const need = (res: ResourceType) => {
    if (!hasHardGroup(n, res)) missing.push(`${res} requirement`);
  };
  const needBackup = (kind: string) => {
    if (!hasBackup(n, kind)) missing.push(`${kind} backup`);
  };
  switch (n.kind) {
    case 'district':
      need('power');
      need('water');
      break;
    case 'hospital':
      need('power');
      need('water');
      needBackup('generator');
      needBackup('reservoir');
      break;
    case 'telecom_tower':
      need('power');
      needBackup('battery');
      break;
    case 'pump_station':
      need('power');
      need('water');
      break;
    case 'water_tower':
      need('water');
      break;
    case 'substation':
    case 'water_plant':
    case 'traffic_signals':
      need('power');
      break;
    case 'fire_station':
      need('power');
      break;
    case 'power_plant':
      break;
  }
  return missing;
}

export function validateCity(city: CityGraph): readonly CityValidationIssue[] {
  const issues: CityValidationIssue[] = [];
  const add = (code: Code, nodeId: NodeId | null, message: string) => issues.push({ code, nodeId, message });

  // BAD_COUNTS
  const spec = CITY_SIZE_SPEC[city.size];
  const counts = Object.fromEntries(NODE_KINDS.map((k) => [k, 0])) as Record<NodeKind, number>;
  for (const n of city.nodes) counts[n.kind] = (counts[n.kind] ?? 0) + 1;
  for (const k of NODE_KINDS) {
    if (counts[k] !== spec.counts[k]) add('BAD_COUNTS', null, `expected ${spec.counts[k]} ${k} nodes, found ${counts[k]}`);
  }

  // DUPLICATE_ID
  const byId = new Map<NodeId, CityNode>();
  for (const n of city.nodes) {
    if (byId.has(n.id)) add('DUPLICATE_ID', n.id, `duplicate node id ${n.id}`);
    else byId.set(n.id, n);
  }

  // NODES_NOT_TOPO_SORTED: (rank asc, id asc)
  for (let i = 1; i < city.nodes.length; i++) {
    const a = city.nodes[i - 1]!;
    const b = city.nodes[i]!;
    const ra = KIND_META[a.kind].rank;
    const rb = KIND_META[b.kind].rank;
    if (ra > rb || (ra === rb && a.id > b.id)) {
      add('NODES_NOT_TOPO_SORTED', b.id, `${b.id} is out of (rank, id) order after ${a.id}`);
      break;
    }
  }

  for (const n of city.nodes) {
    // OUT_OF_BOUNDS
    if (!(Math.abs(n.position.x) <= city.extent && Math.abs(n.position.z) <= city.extent)) {
      add('OUT_OF_BOUNDS', n.id, `${n.id} at (${n.position.x}, ${n.position.z}) is outside extent ${city.extent}`);
    }
    // requirement groups
    for (const g of n.requires) {
      if (g.anyOf.length === 0) {
        add('EMPTY_GROUP', n.id, `${n.id} has an empty ${g.resource} group`);
        continue;
      }
      for (let i = 1; i < g.anyOf.length; i++) {
        if (!(g.anyOf[i - 1]! < g.anyOf[i]!)) {
          add('UNSORTED_GROUP', n.id, `${n.id} ${g.resource} group is not strictly ascending`);
          break;
        }
      }
      for (const pid of g.anyOf) {
        const p = byId.get(pid);
        if (!p) {
          add('UNKNOWN_PROVIDER', n.id, `${n.id} requires unknown provider ${pid}`);
          continue;
        }
        if (!p.provides.includes(g.resource)) {
          add('PROVIDER_LACKS_RESOURCE', n.id, `${pid} does not provide ${g.resource} (required by ${n.id})`);
        }
        if (KIND_META[p.kind].rank >= KIND_META[n.kind].rank) {
          add('RANK_VIOLATION', n.id, `provider ${pid} (rank ${KIND_META[p.kind].rank}) must rank below ${n.id} (rank ${KIND_META[n.kind].rank})`);
        }
      }
    }
    // BAD_BACKUP
    const seen = new Set<string>();
    for (const b of n.backups) {
      const expected = BACKUP_COVERS[b.kind];
      if (expected !== b.covers) add('BAD_BACKUP', n.id, `${n.id} ${b.kind} must cover ${expected ?? '?'}, covers ${b.covers}`);
      else if (!(b.capacityHours > 0) || !Number.isFinite(b.capacityHours)) add('BAD_BACKUP', n.id, `${n.id} ${b.kind} has non-positive capacity`);
      else if (!isHardResource(b.covers)) add('BAD_BACKUP', n.id, `${n.id} backup covers a soft resource`);
      if (seen.has(b.covers)) add('BAD_BACKUP', n.id, `${n.id} has more than one backup covering ${b.covers}`);
      seen.add(b.covers);
    }
    // MISSING_ESSENTIAL_DEPENDENCY
    for (const m of essentials(n)) add('MISSING_ESSENTIAL_DEPENDENCY', n.id, `${n.id} (${n.kind}) lacks required ${m}`);
  }
  return issues;
}
