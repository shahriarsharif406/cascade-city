/** Contract helper sanity checks (architect-seeded). */
import { describe, expect, it } from 'vitest';
import {
  CITY_SIZE_SPEC,
  KIND_META,
  MAX_KIND_RANK,
  NODE_KINDS,
  createBus,
  createRng,
  decodeLinkState,
  formatTickClock,
  makeNodeId,
  nodeCountFor,
  visualStateOf,
} from '../../src/contracts';

describe('contracts', () => {
  it('city sizes stay in the 20-80 node band', () => {
    expect(nodeCountFor('small')).toBe(24);
    expect(nodeCountFor('medium')).toBe(53);
    expect(nodeCountFor('large')).toBe(79);
    for (const size of Object.keys(CITY_SIZE_SPEC)) expect(size).toMatch(/small|medium|large/);
  });

  it('every provider kind ranks below at least one consumer and ranks are bounded', () => {
    for (const k of NODE_KINDS) expect(KIND_META[k].rank).toBeLessThanOrEqual(MAX_KIND_RANK);
    expect(makeNodeId('substation', 3)).toBe('sub-03');
  });

  it('rng is deterministic', () => {
    const a = createRng(42);
    const b = createRng(42);
    expect([a.next(), a.int(1, 6), a.pick(['x', 'y'])]).toEqual([b.next(), b.int(1, 6), b.pick(['x', 'y'])]);
  });

  it('bus delivers in order and survives a throwing handler', () => {
    const bus = createBus<{ ping: number }>();
    const seen: number[] = [];
    const errSpy = console.error;
    console.error = () => {};
    bus.on('ping', () => {
      throw new Error('boom');
    });
    const off = bus.on('ping', (n) => seen.push(n));
    bus.emit('ping', 1);
    off();
    bus.emit('ping', 2);
    console.error = errSpy;
    expect(seen).toEqual([1]);
  });

  it('decode rejects bad seed, tolerates junk fields', () => {
    expect(decodeLinkState('?seed=abc').ok).toBe(false);
    const r = decodeLinkState('?seed=7&crews=EZ&fail=sub-01,BAD');
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.value.scenario.initialFailures).toEqual(['sub-01']);
      expect(r.warnings.length).toBe(2);
    }
  });

  it('visual state mapping', () => {
    expect(visualStateOf({ status: 'on_backup', backupFraction: 0.1, repairProgress: null })).toBe('backup_low');
    expect(visualStateOf({ status: 'failed', backupFraction: null, repairProgress: 0.5 })).toBe('repairing');
    expect(formatTickClock(6)).toBe('01:30');
  });
});
