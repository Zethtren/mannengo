import { describe, it, expect } from 'vitest';
import { fnv1a, shardOf, entryChunkOf, SHARD_COUNT } from '../../src/shared/dictFormat';

describe('dictFormat', () => {
  it('fnv1a', () => {
    expect(fnv1a('')).toBe(2166136261);
    expect(fnv1a('a')).toBe(3826002220);
  });
  it('shardOf is in range and stable', () => {
    const s = shardOf('食べる');
    expect(s).toBeGreaterThanOrEqual(0);
    expect(s).toBeLessThan(SHARD_COUNT);
    expect(shardOf('食べる')).toBe(s);
  });
  it('entryChunkOf', () => { expect(entryChunkOf(513)).toBe(2); });
});
