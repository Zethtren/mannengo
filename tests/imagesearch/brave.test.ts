import { describe, it, expect, vi, afterEach } from 'vitest';
import { braveProvider } from '../../src/imagesearch/brave';

afterEach(() => vi.unstubAllGlobals());
describe('braveProvider', () => {
  it('returns urls, skipping svg/gif, sends token', async () => {
    const f = vi.fn().mockResolvedValue({ ok: true, status: 200, json: async () => ({ results: [
      { properties: { url: 'https://a.com/1.jpg' } },
      { properties: { url: 'https://a.com/2.svg' } },
      { properties: { url: 'https://a.com/3.png?x=1' } },
    ] }) });
    vi.stubGlobal('fetch', f);
    expect(await braveProvider.search('KEY', '猫')).toEqual(['https://a.com/1.jpg', 'https://a.com/3.png?x=1']);
    const [url, init] = f.mock.calls[0];
    expect(url).toContain('https://api.search.brave.com/res/v1/images/search?');
    expect(url).toContain('safesearch=strict');
    expect(url).toContain('count=5');
    expect(init.headers['X-Subscription-Token']).toBe('KEY');
  });
  it('429 -> []', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 429, json: async () => ({}) }));
    expect(await braveProvider.search('K', 'q')).toEqual([]);
  });
});
