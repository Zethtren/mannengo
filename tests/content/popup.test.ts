import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('webextension-polyfill', () => ({ default: { runtime: { getURL: (p: string) => p, sendMessage: vi.fn() } } }));

import { Popup } from '../../src/content/popup';
import { UserFacingError, type DictEntry, type LookupResult } from '../../src/shared/types';

const flush = () => new Promise((r) => setTimeout(r, 0));

function entry(over: Partial<DictEntry> = {}): DictEntry {
  return {
    id: 1, headword: '食べる', reading: 'たべる', common: true, pitch: [2],
    senses: [{ pos: ['v1'], glosses: ['to eat'], misc: [] }, { pos: ['v1'], glosses: ['to live on'], misc: [] }],
    definitionsJa: [], ...over,
  };
}
const result = (e: DictEntry): LookupResult => ({ matchedText: '食べた', dictionaryForm: e.headword, reasons: ['past'], entries: [e] });
const anchor = { left: 10, top: 10, right: 50, bottom: 30, width: 40, height: 20, x: 10, y: 10 } as DOMRect;

function setup() {
  const host = document.createElement('div');
  document.body.appendChild(host);
  const root = host.attachShadow({ mode: 'open' });
  return { root, popup: new Popup(root) };
}
const handlers = (over: Partial<Parameters<Popup['open']>[2]> = {}) =>
  ({ onAdd: async () => {}, existingCount: async () => 0, ...over });

describe('Popup', () => {
  beforeEach(() => { document.body.innerHTML = ''; });

  it('omits the 日本語 section when definitionsJa is empty', () => {
    const { root, popup } = setup();
    popup.open([result(entry())], anchor, handlers());
    const text = root.querySelector('.km-popup')!.textContent!;
    expect(text).toContain('EN');
    expect(text).toContain('to eat');
    expect(text).not.toContain('日本語');
    expect(root.querySelector('ruby')).not.toBeNull();
    expect(root.querySelector('.km-pitch svg')).not.toBeNull();
  });

  it('renders both sections when JA definitions exist', () => {
    const { root, popup } = setup();
    popup.open([result(entry({ definitionsJa: ['食物を口に入れる。'] }))], anchor, handlers());
    const text = root.querySelector('.km-popup')!.textContent!;
    expect(text).toContain('EN');
    expect(text).toContain('日本語');
    expect(text).toContain('食物を口に入れる。');
  });

  it('shows the Already in deck badge and keeps Add enabled', async () => {
    const { root, popup } = setup();
    popup.open([result(entry())], anchor, handlers({ existingCount: async () => 2 }));
    await flush();
    expect(root.querySelector('.km-popup')!.textContent).toContain('Already in deck (2)');
    const btn = root.querySelector<HTMLButtonElement>('.km-add')!;
    expect(btn.disabled).toBe(false);
  });

  it('shows the error message and its fix when onAdd rejects', async () => {
    const { root, popup } = setup();
    const onAdd = vi.fn(async () => { throw new UserFacingError('Cannot reach Anki', 'webCorsOriginList …'); });
    popup.open([result(entry())], anchor, handlers({ onAdd }));
    root.querySelector<HTMLButtonElement>('.km-add')!.click();
    await flush(); await flush();
    expect(onAdd).toHaveBeenCalledWith(expect.objectContaining({ id: 1 }), '食べた');
    const text = root.querySelector('.km-popup')!.textContent!;
    expect(text).toContain('Cannot reach Anki');
    expect(text).toContain('webCorsOriginList …');
    expect(root.querySelector('.km-add')!.classList.contains('km-add-error')).toBe(true);
  });

  it('marks the button added on success', async () => {
    const { root, popup } = setup();
    popup.open([result(entry())], anchor, handlers());
    root.querySelector<HTMLButtonElement>('.km-add')!.click();
    await flush(); await flush();
    expect(root.querySelector('.km-add')!.textContent).toContain('✓');
  });

  it('closes on Escape and on an outside click, not on an inside click', () => {
    const { root, popup } = setup();
    popup.open([result(entry())], anchor, handlers());
    root.querySelector('.km-popup')!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, composed: true }));
    expect(popup.isOpen()).toBe(true);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(popup.isOpen()).toBe(false);
    popup.open([result(entry())], anchor, handlers());
    document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    expect(popup.isOpen()).toBe(false);
    expect(root.querySelector('.km-popup')).toBeNull();
  });
});
