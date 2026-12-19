const SELECTORS: Array<[string, string]> = [
  ['meta[property="og:image"]', 'content'],
  ['meta[name="twitter:image"]', 'content'],
  ['link[rel="image_src"]', 'href'],
];

export function findThumbnail(doc: Document): string | undefined {
  for (const [sel, attr] of SELECTORS) {
    const v = doc.querySelector(sel)?.getAttribute(attr)?.trim();
    if (!v) continue;
    try { return new URL(v, doc.baseURI).href; } catch { /* try next */ }
  }
  return undefined;
}
