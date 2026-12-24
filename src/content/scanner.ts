/*
 * Copyright (C) 2024-2026  Yomitan Authors
 * Copyright (C) 2026  Mannengo contributors (modified from Yomitan, 2026)
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
// Text scanning approach adapted from Yomitan (GPL-3.0, github.com/yomidevs/yomitan):
// ext/js/language/text-scanner.js + ext/js/dom/document-util.js — caret-from-point, then read
// forward a bounded number of characters, verifying the caret actually sits on the hovered glyph.
import { send } from '../shared/messaging';
import type { Settings } from '../shared/settings';
import type { Cue, LookupResult, Segment } from '../shared/types';
import type { Overlay } from './overlay';

export interface Caret { node: Node; offset: number }
export type CaretFromPoint = (x: number, y: number, root: ShadowRoot | Document) => Caret | null;
export interface ScanHit { text: string; node: Text; offset: number }

const THROTTLE_MS = 50;
const MAX_SCAN = 20;
/** Plain-hover mode: look up only once the pointer settles, so sweeping to the popup doesn't replace it. */
const HOVER_REST_MS = 90;
const OVERLAY_SELECTOR = '[data-km-overlay]';

/** Text nodes of the subtitle itself, without furigana (<rt>). */
function subtitleNodes(container: Node): Text[] {
  const nodes: Text[] = [];
  const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) if (n.parentNode?.nodeName !== 'RT') nodes.push(n as Text);
  return nodes;
}

function overlayTextNodes(root: ShadowRoot | Document): { container: Element; nodes: Text[] } | null {
  const container = root.querySelector(OVERLAY_SELECTOR);
  if (!container) return null;
  return { container, nodes: subtitleNodes(container) };
}

function rectContains(r: DOMRect, x: number, y: number): boolean {
  return r.width > 0 && r.height > 0 && x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
}

function charRect(node: Text, offset: number): DOMRect | null {
  if (offset < 0 || offset >= node.length) return null;
  try {
    const range = document.createRange();
    range.setStart(node, offset);
    range.setEnd(node, offset + 1);
    return range.getBoundingClientRect();
  } catch {
    return null;
  }
}

/** Default caret lookup: native APIs when they reach into our shadow root, else glyph hit-testing. */
export const defaultCaretFromPoint: CaretFromPoint = (x, y, root) => {
  const doc = document as Document & {
    caretPositionFromPoint?: (x: number, y: number, o?: { shadowRoots?: ShadowRoot[] }) => { offsetNode: Node; offset: number } | null;
    caretRangeFromPoint?: (x: number, y: number) => Range | null;
  };
  const native: Caret[] = [];
  try {
    const p = typeof doc.caretPositionFromPoint === 'function'
      ? doc.caretPositionFromPoint(x, y, root instanceof Document ? undefined : { shadowRoots: [root] })
      : null;
    if (p) native.push({ node: p.offsetNode, offset: p.offset });
  } catch { /* unsupported signature */ }
  try {
    const r = typeof doc.caretRangeFromPoint === 'function' ? doc.caretRangeFromPoint(x, y) : null;
    if (r) native.push({ node: r.startContainer, offset: r.startOffset });
  } catch { /* ignore */ }
  for (const c of native) {
    if (c.node.nodeType !== Node.TEXT_NODE || c.node.parentNode?.nodeName === 'RT') continue;
    // Carets land between glyphs; when over the right half of a glyph they point past it (Yomitan does the same check).
    for (const off of [c.offset, c.offset - 1]) {
      const r = charRect(c.node as Text, off);
      if (r && rectContains(r, x, y)) return { node: c.node, offset: off };
    }
  }
  // Fallback: hit-test each glyph of the (short) subtitle. Works in closed shadow roots.
  const found = overlayTextNodes(root);
  if (!found) return null;
  for (const node of found.nodes) {
    for (let i = 0; i < node.length; i++) {
      const r = charRect(node, i);
      if (r && rectContains(r, x, y)) return { node, offset: i };
    }
  }
  return null;
};

export function scanTextAt(
  root: ShadowRoot | Document, x: number, y: number, maxLen = 20,
  caretFromPoint: CaretFromPoint = defaultCaretFromPoint,
): ScanHit | null {
  let caret: Caret | null;
  try {
    caret = caretFromPoint(x, y, root);
  } catch {
    return null;
  }
  if (!caret || caret.node.nodeType !== Node.TEXT_NODE) return null;
  const found = overlayTextNodes(root);
  if (!found) return null;
  const node = caret.node as Text;
  const index = found.nodes.indexOf(node);
  if (index < 0 || caret.offset < 0 || caret.offset >= node.length) return null;
  let text = '';
  for (let i = index; i < found.nodes.length && text.length < maxLen; i++) {
    text += i === index ? node.data.slice(caret.offset) : found.nodes[i].data;
  }
  const nl = text.indexOf('\n');
  if (nl >= 0) text = text.slice(0, nl);
  text = text.slice(0, maxLen);
  if (!text || /^\s/.test(text)) return null;
  return { text, node, offset: caret.offset };
}

const MODIFIER_PROP = { Shift: 'shiftKey', Alt: 'altKey', Control: 'ctrlKey', Meta: 'metaKey' } as const;

export interface ScannerOptions {
  modifier: Settings['scanModifier'];
  /** Something was found, before its place on screen is measured. */
  beforeHit?(cue: Cue): void;
  onHit(hit: { results: LookupResult[]; rect: DOMRect; cue: Cue }): void;
  caretFromPoint?: CaretFromPoint;
  /** Splits a line into words (default: the background's 'segment'); null/throw = scan from the caret. */
  segmenter?: (text: string) => Promise<Segment[] | null>;
}

const SEGMENT_CACHE_MAX = 32;

export class Scanner {
  private modifier: Settings['scanModifier'];
  private pending: { x: number; y: number } | null = null;
  private pointer: { x: number; y: number } | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private lastScanAt = -Infinity;
  private lastKey = '';
  private seq = 0;
  private readonly root: ShadowRoot;
  private readonly el: HTMLElement;
  private readonly segments = new Map<string, Promise<Segment[] | null>>();

  constructor(private readonly overlay: Overlay, private readonly opts: ScannerOptions) {
    this.modifier = opts.modifier;
    this.root = overlay.root;
    this.el = overlay.element;
    this.el.addEventListener('mousemove', this.onMove);
    this.el.addEventListener('mouseleave', this.onLeave);
    this.el.addEventListener('mouseup', this.onMouseUp);
    document.addEventListener('keydown', this.onKeyDown, true);
  }

  setModifier(m: Settings['scanModifier']): void { this.modifier = m; }

  dispose(): void {
    this.el.removeEventListener('mousemove', this.onMove);
    this.el.removeEventListener('mouseleave', this.onLeave);
    this.el.removeEventListener('mouseup', this.onMouseUp);
    document.removeEventListener('keydown', this.onKeyDown, true);
    if (this.timer) clearTimeout(this.timer);
    this.seq++;
  }

  private readonly onMove = (e: MouseEvent) => {
    this.pointer = { x: e.clientX, y: e.clientY };
    if (this.modifier === 'None') { this.scheduleRest(this.pointer); return; }
    if (!e[MODIFIER_PROP[this.modifier]]) { this.lastKey = ''; return; }
    this.schedule(this.pointer);
  };

  private readonly onLeave = () => {
    this.pointer = null; this.lastKey = '';
    if (this.modifier === 'None' && this.timer) { clearTimeout(this.timer); this.timer = null; }
  };

  /** Pressing the modifier while already hovering scans without needing to move the mouse. */
  private readonly onKeyDown = (e: KeyboardEvent) => {
    if (this.modifier === 'None' || e.key !== this.modifier || !this.pointer || e.repeat) return;
    this.lastKey = '';
    this.schedule(this.pointer);
  };

  private scheduleRest(p: { x: number; y: number }): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => { this.timer = null; void this.scan(p.x, p.y); }, HOVER_REST_MS);
  }

  private schedule(p: { x: number; y: number }): void {
    this.pending = p;
    if (this.timer) return;
    const delay = Math.max(0, THROTTLE_MS - (Date.now() - this.lastScanAt));
    this.timer = setTimeout(() => {
      this.timer = null;
      this.lastScanAt = Date.now();
      const q = this.pending;
      this.pending = null;
      if (q) void this.scan(q.x, q.y);
    }, delay);
  }

  /** Word segments of a line (cached); start fetching early, e.g. when a cue is shown. */
  prefetch(text: string): Promise<Segment[] | null> {
    let p = this.segments.get(text);
    if (!p) {
      const seg = this.opts.segmenter ?? ((t: string) => send('segment', { text: t }));
      p = seg(text).catch((e) => { console.warn('[mannengo] segment failed', e); return null; });
      this.segments.set(text, p);
      if (this.segments.size > SEGMENT_CACHE_MAX) this.segments.delete(this.segments.keys().next().value!);
    }
    return p;
  }

  private async scan(x: number, y: number): Promise<void> {
    const cue = this.overlay.cue;
    if (!cue) return;
    const hit = scanTextAt(this.root, x, y, MAX_SCAN, this.opts.caretFromPoint);
    if (!hit) return;
    // Furigana splits the line into several nodes: work with offsets into the whole line.
    const nodes = subtitleNodes(this.el);
    const line = nodes.map((n) => n.data).join('');
    let { text } = hit;
    let offset = hit.offset + nodes.slice(0, nodes.indexOf(hit.node)).reduce((sum, n) => sum + n.length, 0);
    // Like Yomitan's parser: the hovered character belongs to a word; look that whole word up
    // from its start, so every character of 学校 gives 学校 (not 校 for the second one).
    const segs = await this.prefetch(line);
    if (this.overlay.cue !== cue) return;
    if (segs?.length) {
      const seg = segs.find((s) => offset >= s.start && offset < s.end);
      if (!seg || !seg.word) { this.lastKey = ''; return; }
      // A name the dictionary lacks: look up its characters one by one instead.
      if (!seg.name) offset = seg.start;
      // Just this word: the segmenter already chose the boundaries, so the popup leads with it.
      text = line.slice(offset, seg.end);
    }
    const key = `${offset}\u0000${text}`;
    if (key === this.lastKey) return; // still on the same word/glyph
    this.lastKey = key;
    void this.lookup(text, cue, (results) => this.rangeRect(offset, results[0].matchedText.length));
  }

  /** Clear the "same glyph" memo, e.g. when the popup closes, so re-hovering reopens it. */
  reset(): void { this.lastKey = ''; }

  private readonly onMouseUp = () => {
    const cue = this.overlay.cue;
    if (!cue) return;
    const picked = this.composedSelection() ?? this.legacySelection();
    if (!picked || !picked.text) return;
    void this.lookup(picked.text, cue, () => {
      try {
        const r = picked.rect();
        if (r) return r;
      } catch { /* fall through */ }
      return this.el.getBoundingClientRect();
    });
  };

  /**
   * WebKit hides selections inside (closed) shadow roots from Selection.toString(); Safari 17+
   * exposes them via getComposedRanges. Supports the dictionary form and the older positional form.
   */
  private composedSelection(): { text: string; rect(): DOMRect | null } | null {
    type Composed = Selection & { getComposedRanges?: (...a: unknown[]) => StaticRange[] };
    const sel = document.getSelection() as Composed | null;
    if (!sel || typeof sel.getComposedRanges !== 'function') return null;
    let ranges: StaticRange[] = [];
    try {
      ranges = sel.getComposedRanges({ shadowRoots: [this.root] });
    } catch {
      try { ranges = sel.getComposedRanges(this.root); } catch { return null; }
    }
    const sr = ranges?.[0];
    if (!sr || sr.collapsed || !this.el.contains(sr.startContainer) || !this.el.contains(sr.endContainer)) return null;
    const text = this.textBetween(sr).trim();
    if (!text) return null;
    return {
      text,
      rect: () => {
        const r = document.createRange();
        r.setStart(sr.startContainer, sr.startOffset);
        r.setEnd(sr.endContainer, sr.endOffset);
        return r.getBoundingClientRect();
      },
    };
  }

  private textBetween(sr: StaticRange): string {
    const nodes = subtitleNodes(this.el);
    const si = nodes.indexOf(sr.startContainer as Text), ei = nodes.indexOf(sr.endContainer as Text);
    if (si < 0 || ei < 0) {
      // Element-boundary endpoints: let a live Range do the walking.
      try {
        const r = document.createRange();
        r.setStart(sr.startContainer, sr.startOffset);
        r.setEnd(sr.endContainer, sr.endOffset);
        const picked = r.cloneContents();
        picked.querySelectorAll('rt').forEach((rt) => rt.remove());
        return picked.textContent ?? '';
      } catch { return ''; }
    }
    let out = '';
    for (let i = si; i <= ei; i++) {
      const d = nodes[i].data;
      out += d.slice(i === si ? sr.startOffset : 0, i === ei ? sr.endOffset : d.length);
    }
    return out;
  }

  private legacySelection(): { text: string; rect(): DOMRect | null } | null {
    const sel = (this.root as ShadowRoot & { getSelection?: () => Selection | null }).getSelection?.() ?? document.getSelection();
    // Only a real (non-collapsed) selection made in our overlay: a plain click must never look up
    // whatever page text happens to be selected elsewhere.
    if (!sel || sel.isCollapsed || !sel.rangeCount) return null;
    const a = sel.anchorNode;
    if (!a || !(a === this.root.host || this.el.contains(a))) return null;
    const text = sel.toString().trim();
    if (!text) return null;
    return { text, rect: () => (sel.rangeCount ? sel.getRangeAt(0).getBoundingClientRect() : null) };
  }

  private async lookup(text: string, cue: Cue, rectFor: (results: LookupResult[]) => DOMRect): Promise<void> {
    const seq = ++this.seq;
    let results: LookupResult[];
    try {
      results = await send('lookup', { text });
    } catch (e) {
      console.warn('[mannengo] lookup failed', e);
      return;
    }
    if (seq !== this.seq || !results.length) return; // stale, or nothing found: no popup at all
    this.opts.beforeHit?.(cue);
    this.opts.onHit({ results, rect: rectFor(results), cue });
  }

  /** Box around `len` characters of the line, not counting the furigana above them. */
  private rangeRect(offset: number, len: number): DOMRect {
    try {
      const nodes = subtitleNodes(this.el); // read now: furigana may have been drawn since the hover
      const rects: DOMRect[] = [];
      const end = offset + Math.max(1, len);
      let at = 0;
      for (const node of nodes) {
        const from = Math.max(offset, at) - at, to = Math.min(end, at + node.length) - at;
        at += node.length;
        if (from >= to) continue;
        const range = document.createRange();
        range.setStart(node, from);
        range.setEnd(node, to);
        rects.push(range.getBoundingClientRect());
      }
      if (rects.length === 1) return rects[0];
      const left = Math.min(...rects.map((r) => r.left)), top = Math.min(...rects.map((r) => r.top));
      return new DOMRect(left, top, Math.max(...rects.map((r) => r.right)) - left, Math.max(...rects.map((r) => r.bottom)) - top);
    } catch {
      return this.el.getBoundingClientRect();
    }
  }
}
