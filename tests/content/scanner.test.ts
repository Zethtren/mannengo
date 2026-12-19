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
    new Scanner(overlay, { modifier: 'Shift', onHit, caretFromPoint: () => ({ node, offset: 0 }) });
    overlay.element.dispatchEvent(new MouseEvent('mousemove', { clientX: 1, clientY: 1, bubbles: true }));
    await wait(80);
    expect(sendMessage).not.toHaveBeenCalled();
    expect(onHit).not.toHaveBeenCalled();
  });

  for (const text of ['。、！', 'hello world', 'ぬぬぬぬ']) {
    it(`opens nothing when lookup of "${text}" returns []`, async () => {
      const { root, overlay, popup } = setup();
      overlay.show({ start: 0, end: 1, text });
      const node = firstText(overlay.element);
      const onHit = vi.fn((h: { results: LookupResult[]; rect: DOMRect }) => popup.open(h.results, h.rect, {
        onAdd: async () => {}, existingCount: async () => 0,
      }));
      new Scanner(overlay, { modifier: 'Shift', onHit, caretFromPoint: () => ({ node, offset: 0 }) });
      overlay.element.dispatchEvent(new MouseEvent('mousemove', { clientX: 1, clientY: 1, shiftKey: true, bubbles: true }));
      await wait(80);
      expect(sendMessage).toHaveBeenCalledWith({ type: 'lookup', payload: { text } });
      expect(onHit).not.toHaveBeenCalled();
      expect(popup.isOpen()).toBe(false);
      expect(root.querySelector('.km-popup')).toBeNull();
    });
  }

  it('calls onHit with results and the current cue when lookup finds something', async () => {
    const hit: LookupResult = { matchedText: '猫', dictionaryForm: '猫', reasons: [], entries: [] };
    sendMessage.mockResolvedValueOnce({ ok: true, value: [hit] });
    const { overlay } = setup();
    const cue = { start: 0, end: 1, text: '猫が' };
    overlay.show(cue);
    const node = firstText(overlay.element);
    const onHit = vi.fn();
    new Scanner(overlay, { modifier: 'Shift', onHit, caretFromPoint: () => ({ node, offset: 0 }) });
    overlay.element.dispatchEvent(new MouseEvent('mousemove', { clientX: 1, clientY: 1, shiftKey: true, bubbles: true }));
    await wait(80);
    expect(onHit).toHaveBeenCalledTimes(1);
    expect(onHit.mock.calls[0][0]).toMatchObject({ results: [hit], cue });
  });
});
