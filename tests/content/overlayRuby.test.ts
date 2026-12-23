import { describe, it, expect, vi, beforeEach } from 'vitest';
const lookups: string[] = [];
vi.mock('webextension-polyfill', () => ({ default: { runtime: { getURL: (p: string) => p, sendMessage: async (m: { payload: { text: string } }) => {
  lookups.push(m.payload.text);
  return { ok: true, value: [{ matchedText: m.payload.text, dictionaryForm: '', reasons: [], entries: [] }] };
} } } }));
import { Overlay } from '../../src/content/overlay';
import { Scanner, defaultCaretFromPoint, scanTextAt } from '../../src/content/scanner';
import { extractFurigana } from '../../src/subtitles/inlineFurigana';
import { DEFAULT_SETTINGS } from '../../src/shared/settings';

const make = (text: string) => {
  const host = document.createElement('div'); document.body.append(host);
  const root = host.attachShadow({ mode: 'open' });
  const overlay = new Overlay(root, DEFAULT_SETTINGS);
  overlay.show(extractFurigana({ start: 0, end: 1, text }));
  const nodes: Text[] = []; const w = document.createTreeWalker(overlay.element, NodeFilter.SHOW_TEXT);
  for (let n = w.nextNode(); n; n = w.nextNode()) nodes.push(n as Text);
  return { root, overlay, node: (data: string) => nodes.find((n) => n.data === data)! };
};
beforeEach(() => { document.body.innerHTML = ''; lookups.length = 0; });

describe('furigana in the overlay', () => {
  it('is real ruby over its kanji', () => {
    expect(make('私は撫子(なでしこ)だよ').overlay.element.firstElementChild!.innerHTML).toBe('私は<ruby>撫子<rt>なでしこ</rt></ruby>だよ');
  });
  it('text is never parsed as HTML', () => {
    expect(make('<b>撫子(なでしこ)').overlay.element.querySelector('b')).toBeNull();
  });
  it('scanning reads across the ruby and skips the readings', () => {
    const { root, node } = make('私は撫子(なでしこ)だよ');
    expect(scanTextAt(root, 1, 1, 20, () => ({ node: node('私は'), offset: 0 }))!.text).toBe('私は撫子だよ');
    expect(scanTextAt(root, 1, 1, 20, () => ({ node: node('なでしこ'), offset: 0 }))).toBeNull();
  });
  it('hovering finds the whole word even when it spans several pieces', async () => {
    const { overlay, node } = make('甘い食べ物(たべもの)だ');
    const segmenter = vi.fn(async () => [{ start: 0, end: 2, word: true }, { start: 2, end: 5, word: true }, { start: 5, end: 6, word: true }]);
    const onHit = vi.fn();
    const s = new Scanner(overlay, { modifier: 'None', onHit, segmenter, caretFromPoint: () => ({ node: node('物'), offset: 0 }) });
    overlay.element.dispatchEvent(new MouseEvent('mousemove', { clientX: 1, clientY: 1, bubbles: true }));
    await new Promise((r) => setTimeout(r, 140));
    expect(segmenter).toHaveBeenCalledWith('甘い食べ物だ');
    expect(lookups).toEqual(['食べ物']);
    expect(onHit).toHaveBeenCalledTimes(1);
    s.dispose();
  });
  it('glyph hit-testing never lands on a reading', () => {
    const { root } = make('撫子(なでしこ)');
    const orig = Range.prototype.getBoundingClientRect;
    Range.prototype.getBoundingClientRect = () => ({ left: 0, right: 10, top: 0, bottom: 10, width: 10, height: 10 }) as DOMRect;
    try { expect((defaultCaretFromPoint(5, 5, root)!.node as Text).data).toBe('撫子'); } finally { Range.prototype.getBoundingClientRect = orig; }
  });
});
