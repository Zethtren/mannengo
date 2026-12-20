import type { CueStore } from '../subtitles/cueStore';
import type { Cue } from '../shared/types';
import { deepQueryAll } from './dom';

/** Visible caption text of the matched elements: one line per <br>/block, whitespace trimmed. */
export function captionText(els: Element[]): string {
  const lines: string[] = [];
  let cur = '';
  const flush = () => { const t = cur.replace(/\s+/g, ' ').trim(); if (t) lines.push(t); cur = ''; };
  const walk = (n: Node) => {
    if (n.nodeType === Node.TEXT_NODE) { cur += (n as Text).data; return; }
    if (n.nodeType !== Node.ELEMENT_NODE) return;
    const el = n as Element;
    if (el.tagName === 'BR') { flush(); return; }
    if (el.tagName === 'RT' || el.tagName === 'RP' || el.tagName === 'STYLE' || el.tagName === 'SCRIPT') return; // keep base text of ruby only
    const block = /^(DIV|P|LI)$/.test(el.tagName);
    if (block) flush();
    for (const c of el.childNodes) walk(c);
    if (block) flush();
  };
  for (const el of els) { walk(el); flush(); }
  return lines.join('\n');
}

/** Outermost matches only, so nested matches (container + its lines) aren't read twice. */
function outermost(els: Element[]): Element[] {
  return els.filter((el) => !els.some((o) => o !== el && o.contains(el)));
}

/**
 * Live caption source for DOM-rendered subtitles (Netflix, Disney+, Max). Each change in the
 * visible caption text pushes a cue starting at video.currentTime (provisional end +10 s) and
 * closes the previous cue's end at the change time.
 */
export function domCaptionSource(
  selectors: string[], video: HTMLVideoElement, store: CueStore,
  opts: { root?: Node; deep?: boolean; accept?: (text: string) => boolean } = {},
): { dispose(): void } {
  const doc = video.ownerDocument;
  const root = opts.root ?? doc.body ?? doc.documentElement;
  let open: Cue | null = null;
  let lastText = '';
  let scheduled = false;

  const read = (): string => {
    for (const sel of selectors) {
      const els = opts.deep ? deepQueryAll(doc, sel) : [...doc.querySelectorAll(sel)];
      if (els.length) {
        const text = captionText(outermost(els));
        return !opts.accept || opts.accept(text) ? text : '';
      }
    }
    return '';
  };

  const update = () => {
    scheduled = false;
    const text = read();
    if (text === lastText) return;
    lastText = text;
    const now = video.currentTime;
    if (open && now >= open.start) open.end = now;
    open = text ? store.push({ start: now, end: now + 10, text }) : null;
  };

  // Coalesce bursts of mutations (one caption change touches many nodes) into one read.
  const mo = new MutationObserver(() => {
    if (scheduled) return;
    scheduled = true;
    queueMicrotask(update);
  });
  mo.observe(root, { childList: true, subtree: true, characterData: true });
  update();

  return {
    dispose() {
      mo.disconnect();
      scheduled = true; // swallow a pending microtask
    },
  };
}
