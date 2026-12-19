/** Small DOM helpers shared by the site adapters. */

export const hostIs = (location: Location, re: RegExp): boolean => re.test(location.hostname);

/** querySelectorAll that also descends into open shadow roots (Disney+ renders its player in one). */
export function deepQueryAll<T extends Element>(root: Document | Element | ShadowRoot, selector: string): T[] {
  const out: T[] = [...root.querySelectorAll<T>(selector)];
  const walk = (node: Document | Element | ShadowRoot) => {
    for (const el of node.querySelectorAll('*')) {
      if (el.shadowRoot) {
        out.push(...el.shadowRoot.querySelectorAll<T>(selector));
        walk(el.shadowRoot);
      }
    }
  };
  walk(root);
  return out;
}

/**
 * The main <video>: the largest one with a rendered box. In environments without layout
 * (or before the first paint) every rect is empty, so fall back to the first candidate.
 */
export function largestVideo(doc: Document, opts: { deep?: boolean; prefer?: string } = {}): HTMLVideoElement | null {
  if (opts.prefer) {
    const preferred = doc.querySelector<HTMLVideoElement>(opts.prefer);
    if (preferred) return preferred;
  }
  const videos = opts.deep ? deepQueryAll<HTMLVideoElement>(doc, 'video') : [...doc.querySelectorAll('video')];
  if (!videos.length) return null;
  let best: HTMLVideoElement | null = null;
  let bestArea = 0;
  for (const v of videos) {
    const r = v.getBoundingClientRect();
    const area = r.width * r.height;
    if (area > bestArea) { best = v; bestArea = area; }
  }
  return best ?? videos[0];
}
