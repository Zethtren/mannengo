import { describe, it, expect, vi, afterEach } from 'vitest';
import { fetchShardLoader } from '../../src/dictionary/shardLoader';

afterEach(() => { vi.unstubAllGlobals(); });

function stubFetch(handler: (url: string) => Response) {
  const f = vi.fn(async (url: string) => handler(url));
  vi.stubGlobal('fetch', f);
  return f;
}

describe('fetchShardLoader', () => {
  it('fetches term shards and entry chunks under baseUrl and caches them', async () => {
    const f = stubFetch((url) => new Response(JSON.stringify(url.includes('/terms/') ? { 食べる: [1] } : { 1: { id: 1 } })));
    const loader = fetchShardLoader('safari-web-extension://x/dict/');
    expect(await loader.terms(7)).toEqual({ 食べる: [1] });
    expect(await loader.terms(7)).toEqual({ 食べる: [1] });
    expect(await loader.entries(0)).toEqual({ 1: { id: 1 } });
    expect(f.mock.calls.map((c) => c[0])).toEqual([
      'safari-web-extension://x/dict/terms/7.json',
      'safari-web-extension://x/dict/entries/0.json',
    ]);
  });

  it('accepts a baseUrl without trailing slash', async () => {
    const f = stubFetch(() => new Response('{}'));
    await fetchShardLoader('x://y/dict').terms(1);
    expect(f.mock.calls[0][0]).toBe('x://y/dict/terms/1.json');
  });

  it('evicts least recently used shards beyond 64', async () => {
    const f = stubFetch(() => new Response('{}'));
    const loader = fetchShardLoader('b/');
    for (let i = 0; i < 64; i++) await loader.terms(i);
    await loader.terms(0); // touch 0 -> most recent
    await loader.terms(64); // evicts 1
    expect(f).toHaveBeenCalledTimes(65);
    await loader.terms(0);
    expect(f).toHaveBeenCalledTimes(65);
    await loader.terms(1);
    expect(f).toHaveBeenCalledTimes(66);
  });

  it('treats a missing shard as empty and does not cache failures', async () => {
    let fail = true;
    const f = stubFetch((url) => {
      if (url.includes('/terms/')) return new Response('', { status: 404 });
      if (fail) { fail = false; return new Response('', { status: 500 }); }
      return new Response('{"2":{"id":2}}');
    });
    const loader = fetchShardLoader('b/');
    expect(await loader.terms(3)).toEqual({});
    await expect(loader.entries(0)).rejects.toThrow();
    expect(await loader.entries(0)).toEqual({ 2: { id: 2 } });
    expect(f).toHaveBeenCalledTimes(3);
  });
  it('warns once when term shards are missing', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    stubFetch(() => new Response('', { status: 404 }));
    const loader = fetchShardLoader('b/');
    await loader.terms(1); await loader.terms(2); await loader.entries(0);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0][0])).toContain('terms/1.json');
    warn.mockRestore();
  });
});
