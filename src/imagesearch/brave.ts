import type { ImageSearchProvider } from './provider';

const SKIP = /\.(svg|gif)(\?|#|$)/i;

export const braveProvider: ImageSearchProvider = {
  id: 'brave',
  async search(apiKey, query) {
    const url = `https://api.search.brave.com/res/v1/images/search?q=${encodeURIComponent(query)}&safesearch=strict&count=5`;
    try {
      const res = await fetch(url, { headers: { 'X-Subscription-Token': apiKey, Accept: 'application/json' } });
      if (!res.ok) return [];
      const data = await res.json();
      const out: string[] = [];
      for (const r of data?.results ?? []) {
        const u = r?.properties?.url;
        if (typeof u === 'string' && !SKIP.test(u)) out.push(u);
      }
      return out;
    } catch {
      return [];
    }
  },
};
