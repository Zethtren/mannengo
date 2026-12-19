import { describe, it, expect, vi, beforeEach } from 'vitest';

const sendMessage = vi.fn(async (_m: unknown) => ({ ok: true, value: [] as unknown[] }));
vi.mock('webextension-polyfill', () => ({
  default: { runtime: { getURL: (p: string) => p, sendMessage: (m: unknown) => sendMessage(m) } },
}));

import { Overlay } from '../../src/content/overlay';
import { Scanner, scanTextAt } from '../../src/content/scanner';
import { Popup } from '../../src/content/popup';
import { DEFAULT_SETTINGS } from '../../src/shared/settings';
import type { LookupResult } from '../../src/shared/types';

/** Glyph-level tests: no word segmentation (and no extra 'segment' messages). */
const noSeg = async () => null;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

function setup() {
  const host = document.createElement('div');
  document.body.appendChild(host);
  const root = host.attachShadow({ mode: 'open' });
  const overlay = new Overlay(root, DEFAULT_SETTINGS);
  const popup = new Popup(root);
  return { root, overlay, popup };
}

function firstText(el: HTMLElement): Text {
  const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  return w.nextNode() as Text;
}

describe('scanTextAt', () => {
  beforeEach(() => { document.body.innerHTML = ''; });

  it('does not throw when caretRangeFromPoint is missing', () => {
    const { root, overlay } = setup();
    overlay.show({ start: 0, end: 1, text: '猫が好き' });
    expect(() => scanTextAt(root, 5, 5)).not.toThrow();
  });

  it('reads forward from the caret, restricted to overlay text, up to maxLen', () => {
    const { root, overlay } = setup();
    overlay.show({ start: 0, end: 1, text: '猫が好きです' });
    const node = firstText(overlay.element);
    const hit = scanTextAt(root, 1, 1, 3, () => ({ node, offset: 2 }));
    expect(hit).toEqual({ text: '好きで', node, offset: 2 });
    const outside = document.createTextNode('外');
    expect(scanTextAt(root, 1, 1, 20, () => ({ node: outside, offset: 0 }))).toBeNull();
  });
});

describe('Scanner', () => {
  beforeEach(() => { document.body.innerHTML = ''; sendMessage.mockClear(); });

  it('ignores hover when the modifier is not held', async () => {
    const { overlay } = setup();
    overlay.show({ start: 0, end: 1, text: '猫' });
    const node = firstText(overlay.element);
    const onHit = vi.fn();
    new Scanner(overlay, { segmenter: noSeg, modifier: 'Shift', onHit, caretFromPoint: () => ({ node, offset: 0 }) });
    overlay.element.dispatchEvent(new MouseEvent('mousemove', { clientX: 1, clientY: 1, bubbles: true }));
    await wait(80);
    expect(sendMessage).not.toHaveBeenCalled();
    expect(onHit).not.toHaveBeenCalled();
  });

  it("modifier 'None' looks up on plain hover", async () => {
    const { overlay } = setup();
    overlay.show({ start: 0, end: 1, text: '猫' });
    const node = firstText(overlay.element);
    new Scanner(overlay, { segmenter: noSeg, modifier: 'None', onHit: vi.fn(), caretFromPoint: () => ({ node, offset: 0 }) });
    overlay.element.dispatchEvent(new MouseEvent('mousemove', { clientX: 1, clientY: 1, bubbles: true }));
    await wait(150);
    expect(sendMessage).toHaveBeenCalledWith(expect.objectContaining({ type: 'lookup' }));
  });

  it("defaults to plain hover (scanModifier 'None')", () => {
    expect(DEFAULT_SETTINGS.scanModifier).toBe('None');
  });

  for (const text of ['。、！', 'hello world', 'ぬぬぬぬ']) {
    it(`opens nothing when lookup of "${text}" returns []`, async () => {
      const { root, overlay, popup } = setup();
      overlay.show({ start: 0, end: 1, text });
      const node = firstText(overlay.element);
      const onHit = vi.fn((h: { results: LookupResult[]; rect: DOMRect }) => popup.open(h.results, h.rect, {
        onAdd: async () => {}, existingCount: async () => 0,
      }));
      new Scanner(overlay, { segmenter: noSeg, modifier: 'Shift', onHit, caretFromPoint: () => ({ node, offset: 0 }) });
      overlay.element.dispatchEvent(new MouseEvent('mousemove', { clientX: 1, clientY: 1, shiftKey: true, bubbles: true }));
      await wait(80);
      expect(sendMessage).toHaveBeenCalledWith({ type: 'lookup', payload: { text } });
      expect(onHit).not.toHaveBeenCalled();
      expect(popup.isOpen()).toBe(false);
      expect(root.querySelector('.km-popup')).toBeNull();
    });
  }

  it('looks up a shadow-root selection via getComposedRanges when toString() is empty', async () => {
    const { root, overlay } = setup();
    overlay.show({ start: 0, end: 1, text: '猫が好きです' });
    const node = firstText(overlay.element);
    const getComposedRanges = vi.fn((_o: unknown) => [{ startContainer: node, startOffset: 2, endContainer: node, endOffset: 4, collapsed: false }]);
    const sel = { toString: () => '', rangeCount: 0, getComposedRanges };
    const spy = vi.spyOn(document, 'getSelection').mockReturnValue(sel as unknown as Selection);
    new Scanner(overlay, { segmenter: noSeg, modifier: 'Shift', onHit: vi.fn() });
    overlay.element.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
    await wait(10);
    spy.mockRestore();
    expect(getComposedRanges).toHaveBeenCalledWith({ shadowRoots: [root] });
    expect(sendMessage).toHaveBeenCalledWith({ type: 'lookup', payload: { text: '好き' } });
  });

  it('legacy fallback ignores page selections outside the overlay and collapsed selections', async () => {
    const { overlay } = setup();
    overlay.show({ start: 0, end: 1, text: '猫が好きです' });
    const outside = document.createElement('p');
    outside.textContent = '関係ない文章';
    document.body.appendChild(outside);
    const fake = (o: Partial<Selection>) => vi.spyOn(document, 'getSelection').mockReturnValue({ rangeCount: 1, isCollapsed: false, toString: () => '関係ない', getRangeAt: () => document.createRange(), ...o } as unknown as Selection);
    new Scanner(overlay, { segmenter: noSeg, modifier: 'Shift', onHit: vi.fn() });
    let spy = fake({ anchorNode: outside.firstChild });
    overlay.element.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
    spy.mockRestore();
    spy = fake({ anchorNode: firstText(overlay.element), isCollapsed: true, toString: () => '' });
    overlay.element.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
    spy.mockRestore();
    await wait(10);
    expect(sendMessage).not.toHaveBeenCalled();
    spy = fake({ anchorNode: firstText(overlay.element), toString: () => '好き' });
    overlay.element.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
    spy.mockRestore();
    await wait(10);
    expect(sendMessage).toHaveBeenCalledWith({ type: 'lookup', payload: { text: '好き' } });
    outside.remove();
  });

  it('reset() lets a re-hover of the same glyph look up again', async () => {
    const hit: LookupResult = { matchedText: '猫', dictionaryForm: '猫', reasons: [], entries: [] };
    sendMessage.mockResolvedValue({ ok: true, value: [hit] });
    const { overlay } = setup();
    overlay.show({ start: 0, end: 1, text: '猫' });
    const node = firstText(overlay.element);
    const onHit = vi.fn();
    const scanner = new Scanner(overlay, { segmenter: noSeg, modifier: 'Shift', onHit, caretFromPoint: () => ({ node, offset: 0 }) });
    const move = () => overlay.element.dispatchEvent(new MouseEvent('mousemove', { clientX: 1, clientY: 1, shiftKey: true, bubbles: true }));
    move(); await wait(80);
    move(); await wait(80);
    expect(onHit).toHaveBeenCalledTimes(1);
    scanner.reset();
    move(); await wait(80);
    expect(onHit).toHaveBeenCalledTimes(2);
    sendMessage.mockResolvedValue({ ok: true, value: [] });
  });

  it('with onClose wired to reset(), re-opening the popup does not cause same-glyph re-lookups', async () => {
    const e = { id: 1, headword: '猫', reading: 'ねこ', senses: [], definitionsJa: [], pitch: [], common: false };
    const hit: LookupResult = { matchedText: '猫', dictionaryForm: '猫', reasons: [], entries: [e] };
    sendMessage.mockResolvedValue({ ok: true, value: [hit] });
    const { overlay, popup } = setup();
    overlay.show({ start: 0, end: 1, text: '猫' });
    const node = firstText(overlay.element);
    const scanner = new Scanner(overlay, { segmenter: noSeg,
      modifier: 'Shift', caretFromPoint: () => ({ node, offset: 0 }),
      onHit: (h) => popup.open(h.results, h.rect, { onAdd: async () => {}, existingCount: async () => 0 }),
    });
    popup.onClose = () => scanner.reset();
    popup.open([hit], new DOMRect(), { onAdd: async () => {}, existingCount: async () => 0 }); // already open
    const move = () => overlay.element.dispatchEvent(new MouseEvent('mousemove', { clientX: 1, clientY: 1, shiftKey: true, bubbles: true }));
    move(); await wait(80);
    move(); await wait(80);
    expect(sendMessage).toHaveBeenCalledTimes(1);
    expect(popup.isOpen()).toBe(true);
    popup.close();
    move(); await wait(80);
    expect(sendMessage).toHaveBeenCalledTimes(2);
    sendMessage.mockResolvedValue({ ok: true, value: [] });
  });

  it('calls onHit with results and the current cue when lookup finds something', async () => {
    const hit: LookupResult = { matchedText: '猫', dictionaryForm: '猫', reasons: [], entries: [] };
    sendMessage.mockResolvedValueOnce({ ok: true, value: [hit] });
    const { overlay } = setup();
    const cue = { start: 0, end: 1, text: '猫が' };
    overlay.show(cue);
    const node = firstText(overlay.element);
    const onHit = vi.fn();
    new Scanner(overlay, { segmenter: noSeg, modifier: 'Shift', onHit, caretFromPoint: () => ({ node, offset: 0 }) });
    overlay.element.dispatchEvent(new MouseEvent('mousemove', { clientX: 1, clientY: 1, shiftKey: true, bubbles: true }));
    await wait(80);
    expect(onHit).toHaveBeenCalledTimes(1);
    expect(onHit.mock.calls[0][0]).toMatchObject({ results: [hit], cue });
  });

  describe('word segments', () => {
    const segs = async () => [
      { start: 0, end: 2, word: true }, { start: 2, end: 3, word: true }, { start: 3, end: 4, word: false },
    ];
    const lookups = () => sendMessage.mock.calls.map((c) => (c[0] as { payload: { text: string } }).payload.text);

    it('hovering the 2nd character of a word looks up the whole word from its start', async () => {
      const { overlay } = setup();
      overlay.show({ start: 0, end: 1, text: '学校に。' });
      const node = firstText(overlay.element);
      new Scanner(overlay, { modifier: 'None', onHit: vi.fn(), segmenter: segs, caretFromPoint: () => ({ node, offset: 1 }) });
      overlay.element.dispatchEvent(new MouseEvent('mousemove', { clientX: 1, clientY: 1, bubbles: true }));
      await wait(150);
      expect(lookups()).toEqual(['学校に。']);
    });

    it('moving within the same word does not start a new lookup; the next word does', async () => {
      const { overlay } = setup();
      overlay.show({ start: 0, end: 1, text: '学校に。' });
      const node = firstText(overlay.element);
      let off = 0;
      new Scanner(overlay, { modifier: 'None', onHit: vi.fn(), segmenter: segs, caretFromPoint: () => ({ node, offset: off }) });
      const move = async (o: number) => { off = o; overlay.element.dispatchEvent(new MouseEvent('mousemove', { clientX: o, clientY: 1, bubbles: true })); await wait(150); };
      await move(0); await move(1);
      expect(lookups()).toEqual(['学校に。']);
      await move(2);
      expect(lookups()).toEqual(['学校に。', 'に。']);
      await move(3); // punctuation: nothing
      expect(lookups()).toHaveLength(2);
    });
  });
});
