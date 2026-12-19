import { describe, it, expect, vi, beforeEach } from 'vitest';

const store = vi.hoisted(() => new Map<string, unknown>());
vi.mock('webextension-polyfill', () => ({
  default: {
    storage: {
      local: {
        get: async (k: string | null) => (k === null ? structuredClone(Object.fromEntries(store)) : store.has(k) ? { [k]: structuredClone(store.get(k)) } : {}),
        set: async (o: Record<string, unknown>) => { for (const [k, v] of Object.entries(o)) store.set(k, structuredClone(v)); },
        remove: async (k: string | string[]) => { for (const x of [k].flat()) store.delete(x); },
      },
    },
  },
}));

import { cachedCues, cacheKey, savedSummary, clearSaved } from '../../src/jimaku/cache';
import type { JimakuFile } from '../../src/shared/types';

const file = (n: string, ext = 'srt'): JimakuFile => ({ entryId: 1, name: `Foo - ${n}.${ext}`, url: `https://jimaku.cc/entry/1/download/${n}.${ext}`, size: 1, episode: 1 });
const cues = (t: string) => [{ start: 0, end: 1, text: t }];

describe('subtitle cache', () => {
  beforeEach(() => store.clear());

  it('second fetch of the same file is served from storage without the network', async () => {
    const fetcher = vi.fn(async () => cues('一'));
    expect(await cachedCues(file('01'), 1, fetcher)).toEqual(cues('一'));
    expect(await cachedCues(file('01'), 1, fetcher)).toEqual(cues('一'));
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it('keys zips per episode, plain files by url only', () => {
    expect(cacheKey(file('01'), 1)).toBe(cacheKey(file('01'), 2));
    expect(cacheKey(file('all', 'zip'), 1)).not.toBe(cacheKey(file('all', 'zip'), 2));
  });

  it('does not cache failures or empty results', async () => {
    await expect(cachedCues(file('01'), 1, async () => { throw new Error('net'); })).rejects.toThrow('net');
    await cachedCues(file('01'), 1, async () => []);
    const fetcher = vi.fn(async () => cues('x'));
    await cachedCues(file('01'), 1, fetcher);
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it('evicts the least recently used file past the count limit', async () => {
    const limits = { maxFiles: 2, maxBytes: 1e9 };
    await cachedCues(file('01'), 1, async () => cues('1'), limits);
    await cachedCues(file('02'), 1, async () => cues('2'), limits);
    await cachedCues(file('01'), 1, async () => cues('never'), limits); // touch 01
    await cachedCues(file('03'), 1, async () => cues('3'), limits);     // evicts 02
    const refetch = vi.fn(async () => cues('again'));
    expect(await cachedCues(file('01'), 1, refetch, limits)).toEqual(cues('1'));
    expect(await cachedCues(file('02'), 1, refetch, limits)).toEqual(cues('again'));
    expect(refetch).toHaveBeenCalledTimes(1);
    expect((await savedSummary()).files).toBe(2);
  });

  it('evicts past the byte limit but always keeps the newest file', async () => {
    const big = (t: string) => [{ start: 0, end: 1, text: t.repeat(500) }];
    const limits = { maxFiles: 100, maxBytes: 1000 };
    await cachedCues(file('01'), 1, async () => big('a'), limits);
    await cachedCues(file('02'), 1, async () => big('b'), limits);
    expect((await savedSummary()).files).toBe(1);
    await cachedCues(file('03'), 1, async () => big('c'.repeat(5)), limits); // alone over the limit
    expect((await savedSummary()).files).toBe(1);
    const f = vi.fn(async () => big('x'));
    await cachedCues(file('03'), 1, f, limits);
    expect(f).not.toHaveBeenCalled();
  });

  it('summary counts shows and files; clear removes both but not other keys', async () => {
    store.set('km:show:crunchyroll:id:A:s1', { title: 'A', updatedAt: 1 });
    store.set('km:show:crunchyroll:id:B:s1', { title: 'B', updatedAt: 1 });
    store.set('settings', { deck: 'x' });
    store.set('km:crunchyroll:7', { files: [] });
    await cachedCues(file('01'), 1, async () => cues('1'));
    expect(await savedSummary()).toMatchObject({ shows: 2, files: 1 });
    expect((await savedSummary()).bytes).toBeGreaterThan(0);
    await clearSaved();
    expect(await savedSummary()).toMatchObject({ shows: 0, files: 0, bytes: 0 });
    expect([...store.keys()].sort()).toEqual(['km:crunchyroll:7', 'settings']);
  });
});
