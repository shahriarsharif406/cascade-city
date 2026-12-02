/** Engine task 2: one failing fixture per CityValidationIssue code (spec: cascade-engine R1.3-R1.7). */
import { describe, expect, it } from 'vitest';
import type { CityGraph, CityNode, CityValidationIssue } from '../../src/contracts';
import { engine } from '../support/helpers';

const good = engine.generateCity(11, 'small');
const codes = (c: CityGraph): string[] => engine.validateCity(c).map((i: CityValidationIssue) => i.code);
const withNode = (id: string, patch: Partial<CityNode>): CityGraph => ({ ...good, nodes: good.nodes.map((n) => (n.id === id ? { ...n, ...patch } : n)) });

describe('validateCity', () => {
  it('accepts a generated city', () => expect(engine.validateCity(good)).toEqual([]));
  it('BAD_COUNTS', () => expect(codes({ ...good, nodes: good.nodes.slice(1) })).toContain('BAD_COUNTS'));
  it('DUPLICATE_ID', () => expect(codes({ ...good, nodes: [...good.nodes.slice(0, -1), good.nodes[0]!] })).toContain('DUPLICATE_ID'));
  it('UNKNOWN_PROVIDER', () => expect(codes(withNode('dst-01', { requires: [{ resource: 'power', anyOf: ['sub-99'] }, ...good.nodes.find((n) => n.id === 'dst-01')!.requires.slice(1)] }))).toContain('UNKNOWN_PROVIDER'));
  it('PROVIDER_LACKS_RESOURCE', () => {
    const d = good.nodes.find((n) => n.id === 'dst-01')!;
    expect(codes(withNode('dst-01', { requires: [{ resource: 'water', anyOf: ['sub-01'] }, ...d.requires.slice(1)] }))).toContain('PROVIDER_LACKS_RESOURCE');
  });
  it('RANK_VIOLATION', () => {
    const s = good.nodes.find((n) => n.id === 'sub-01')!;
    expect(codes(withNode('sub-01', { requires: [{ resource: 'power', anyOf: ['dst-01'] }] }))).toContain('RANK_VIOLATION');
    expect(s).toBeDefined();
  });
  it('EMPTY_GROUP', () => expect(codes(withNode('sub-01', { requires: [{ resource: 'power', anyOf: [] }] }))).toContain('EMPTY_GROUP'));
  it('UNSORTED_GROUP', () => expect(codes(withNode('dst-01', { requires: [{ resource: 'power', anyOf: ['sub-02', 'sub-01'] }, ...good.nodes.find((n) => n.id === 'dst-01')!.requires.slice(1)] }))).toContain('UNSORTED_GROUP'));
  it('OUT_OF_BOUNDS', () => expect(codes(withNode('dst-01', { position: { x: good.extent + 1, z: 0 } }))).toContain('OUT_OF_BOUNDS'));
  it('BAD_BACKUP', () => {
    expect(codes(withNode('tel-01', { backups: [{ kind: 'battery', covers: 'water', capacityHours: 2 }] }))).toContain('BAD_BACKUP');
    expect(codes(withNode('tel-01', { backups: [{ kind: 'battery', covers: 'power', capacityHours: 0 }] }))).toContain('BAD_BACKUP');
  });
  it('MISSING_ESSENTIAL_DEPENDENCY', () => {
    expect(codes(withNode('dst-01', { requires: [] }))).toContain('MISSING_ESSENTIAL_DEPENDENCY');
    expect(codes(withNode('hsp-01', { backups: [] }))).toContain('MISSING_ESSENTIAL_DEPENDENCY');
    expect(codes(withNode('tel-01', { backups: [] }))).toContain('MISSING_ESSENTIAL_DEPENDENCY');
  });
  it('NODES_NOT_TOPO_SORTED', () => expect(codes({ ...good, nodes: [...good.nodes].reverse() })).toContain('NODES_NOT_TOPO_SORTED'));
});
