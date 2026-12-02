/** Analyst (spec: agent-planner R1): reads the cascade at the frame the user is looking at. */
import {
  formatTickClock,
  type AnalysisReport,
  type CityNode,
  type CriticalNode,
  type DeliberationInput,
  type EngineAPI,
  type NodeId,
  type ResourceType,
} from '../contracts';
import { fmt, nodeMap } from './common';

export function analyze(engine: EngineAPI, input: DeliberationInput): AnalysisReport {
  const { city, scenario, frame } = input;
  const nodes = nodeMap(city);
  const damaged: NodeId[] = [];
  const downByDependency: NodeId[] = [];
  const onBackup: NodeId[] = [];
  for (const n of city.nodes) {
    const s = frame.nodes[n.id]?.status;
    if (s === 'failed') damaged.push(n.id);
    else if (s === 'down_dependency') downByDependency.push(n.id);
    else if (s === 'on_backup') onBackup.push(n.id);
  }
  const baseline = engine.evaluateBaseline(city, scenario).metrics;

  // Exact backup hours and causes come from replaying the baseline to the displayed tick.
  const sim = engine.createSim(city, scenario);
  sim.run(Math.max(0, frame.tick));
  const state = sim.getState();

  const peopleAt = (n: CityNode): number => {
    let p = 0;
    for (const id of engine.downstreamOf(city, n.id)) p += nodes.get(id)?.population ?? 0;
    return p;
  };
  const hoursLeft = (n: CityNode): number | null => {
    const rt = state.nodes[n.id];
    if (!rt) return null;
    const unsatisfied = new Set<ResourceType>();
    for (const g of n.requires) {
      if (g.resource === 'road') continue;
      if (!g.anyOf.some((id) => frame.nodes[id]?.status === 'operational' || frame.nodes[id]?.status === 'on_backup')) unsatisfied.add(g.resource);
    }
    const hours = rt.backups.filter((b) => unsatisfied.has(b.covers) && b.remainingHours > 0).map((b) => b.remainingHours);
    return hours.length > 0 ? Math.min(...hours) : null;
  };

  const critical: CriticalNode[] = [...damaged, ...downByDependency, ...onBackup]
    .map((id) => nodes.get(id)!)
    .map((n): CriticalNode => {
      const status = frame.nodes[n.id]!.status;
      const people = peopleAt(n);
      const left = status === 'on_backup' ? hoursLeft(n) : null;
      const cause = state.nodes[n.id]?.cause;
      const reason =
        status === 'failed'
          ? `${n.name} is damaged and offline; ${fmt(people)} residents sit downstream.`
          : status === 'down_dependency'
            ? `${n.name} lost its supply${cause ? ` (blamed on ${cause})` : ''}; ${fmt(people)} residents sit downstream.`
            : `${n.name} is running on backup${left !== null ? ` with ${left.toFixed(2).replace(/\.?0+$/, '')} h left` : ''}; ${fmt(people)} residents sit downstream.`;
      return { nodeId: n.id, kind: n.kind, peopleAtRisk: people, hoursOfBackupLeft: left, reason };
    })
    .sort((a, b) => b.peopleAtRisk - a.peopleAtRisk || (a.nodeId < b.nodeId ? -1 : 1))
    .slice(0, 8);

  const findings: string[] = [];
  const clock = formatTickClock(frame.tick);
  if (damaged.length + downByDependency.length + onBackup.length === 0) {
    findings.push(`At ${clock} every facility is operational; nothing has failed yet.`);
    findings.push('Flip a switch on any facility to see how a single failure travels through the dependency graph.');
  } else {
    findings.push(
      `At ${clock}: ${damaged.length} facilit${damaged.length === 1 ? 'y is' : 'ies are'} damaged, ${downByDependency.length} more went down by dependency and ${onBackup.length} run on borrowed backup time.`,
    );
    const top = critical[0];
    if (top) findings.push(`Largest exposure: ${nodes.get(top.nodeId)!.name} (${top.nodeId}) with ${fmt(top.peopleAtRisk)} residents downstream.`);
    const clock2 = critical.filter((c) => c.hoursOfBackupLeft !== null).sort((a, b) => a.hoursOfBackupLeft! - b.hoursOfBackupLeft! || (a.nodeId < b.nodeId ? -1 : 1))[0];
    if (clock2) findings.push(`Shortest backup clock: ${nodes.get(clock2.nodeId)!.name} (${clock2.nodeId}) has ${clock2.hoursOfBackupLeft} h left.`);
    findings.push(
      `Doing nothing costs ${fmt(baseline.personHoursLost)} person-hours, reaches cascade depth ${baseline.cascadeDepth}, exhausts ${baseline.backupsExhausted} backups and loses ${fmt(baseline.hospitalIcuHoursLost)} ICU bed-hours (simulation, not a forecast).`,
    );
  }
  return { tick: frame.tick, damaged, downByDependency, onBackup, critical, baseline, findings: findings.slice(0, 4) };
}
