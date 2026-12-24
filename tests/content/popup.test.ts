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

  it('shows the JPDB rank tag only when freq is present', () => {
    const a = setup();
    a.popup.open([result(entry({ freq: 44 }))], anchor, handlers());
    expect(a.root.querySelector('.km-tag-freq')!.textContent).toBe('#44 · very common');
    const b = setup();
    b.popup.open([result(entry())], anchor, handlers());
    expect(b.root.querySelector('.km-tag-freq')).toBeNull();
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
    expect(onAdd).toHaveBeenCalledWith(expect.objectContaining({ id: 1 }), '食べた', expect.objectContaining({ matchedText: '食べた' }));
    expect(root.querySelector('.km-open-settings')).toBeNull();
    const text = root.querySelector('.km-popup')!.textContent!;
    expect(text).toContain('Cannot reach Anki');
    expect(text).toContain('webCorsOriginList …');
    expect(root.querySelector('.km-add')!.classList.contains('km-add-error')).toBe(true);
  });

  it('offers an Open Settings button for the no-deck error', async () => {
    const browser = (await import('webextension-polyfill')).default as unknown as { runtime: { sendMessage: ReturnType<typeof vi.fn> } };
    browser.runtime.sendMessage.mockResolvedValue({ ok: true, value: undefined });
    const { root, popup } = setup();
    const onAdd = vi.fn(async () => { throw new UserFacingError('Choose a deck in Settings', undefined, 'open-settings'); });
    popup.open([result(entry())], anchor, handlers({ onAdd }));
    root.querySelector<HTMLButtonElement>('.km-add')!.click();
    await flush(); await flush();
    expect(root.querySelector('.km-popup')!.textContent).toContain('Choose a deck in Settings');
    const btn = root.querySelector<HTMLButtonElement>('.km-open-settings')!;
    expect(btn.textContent).toBe('Open Settings');
    btn.click();
    expect(browser.runtime.sendMessage).toHaveBeenCalledWith({ type: 'settings.open', payload: {} });
  });

  it('passes the dismissing page mousedown to onClose', () => {
    const { popup } = setup();
    const onClose = vi.fn();
    popup.onClose = onClose;
    popup.open([result(entry())], anchor, handlers());
    const ev = new MouseEvent('mousedown', { bubbles: true, composed: true });
    document.body.dispatchEvent(ev);
    expect(onClose).toHaveBeenCalledWith(ev);
    popup.open([result(entry())], anchor, handlers());
    popup.close();
    expect(onClose).toHaveBeenLastCalledWith(undefined);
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

  it('highlights the matched word (the anchor) while open, one mark at a time', () => {
    const { root, popup } = setup();
    popup.open([result(entry())], anchor, handlers());
    const mark = root.querySelector('.km-mark') as HTMLElement;
    expect(mark).not.toBeNull();
    expect([mark.style.width, mark.style.height]).toEqual(['40px', '20px']);
    popup.open([result(entry())], anchor, handlers()); // replaced, not stacked
    expect(root.querySelectorAll('.km-mark')).toHaveLength(1);
    popup.close();
    expect(root.querySelector('.km-mark')).toBeNull();
  });

  describe('readable entry details', () => {
    const ADV = 'adverb (fukushi)', VS = 'noun or participle which takes the aux. verb suru', UK = 'word usually written using kana alone';
    const boutto = entry({
      headword: 'ぼうっと', reading: 'ぼうっと', pitch: [],
      senses: [
        { pos: [ADV, VS], glosses: ['in a daze'], misc: [UK] },
        { pos: [ADV, VS], glosses: ['dimly'], misc: [UK] },
      ],
    });
    const open = (e: DictEntry, matchedText: string) => {
      const { root, popup } = setup();
      popup.open([{ matchedText, dictionaryForm: e.headword, reasons: [], entries: [e] }], anchor, handlers());
      return root;
    };

    it('shows short tag labels with the full JMdict description as a tooltip', () => {
      const root = open(boutto, 'ぼうっと');
      const pos = [...root.querySelectorAll('.km-pos')] as HTMLElement[];
      expect(pos.map((p) => p.textContent)).toEqual(['adverb', 'suru verb']);
      expect(pos[1].title).toBe(VS);
    });

    it('shows tags shared by every sense once, not on each sense', () => {
      const root = open(boutto, 'ぼうっと');
      expect(root.querySelectorAll('.km-pos')).toHaveLength(2);
      expect(root.querySelectorAll('.km-misc')).toHaveLength(1);
      expect(root.querySelectorAll('.km-sense .km-pos')).toHaveLength(0);
    });

    it('explains the JPDB rank in words', () => {
      const root = open(entry({ freq: 21617 }), '食べる');
      const f = root.querySelector('.km-tag-freq') as HTMLElement;
      expect(f.textContent).toBe('#21,617 · uncommon');
      expect(f.title).toMatch(/JPDB/);
      expect((open(entry({ freq: 44 }), '食べる').querySelector('.km-tag-freq') as HTMLElement).textContent).toBe('#44 · very common');
    });

    it('flags a kanji word that only matched the kana in the subtitle and is rarely written in kana', () => {
      const bouto = entry({ headword: '暴徒', reading: 'ぼうと', freq: 21617, kanaFreq: 44991, senses: [{ pos: ['noun (common) (futsuumeishi)'], glosses: ['rioters'], misc: [] }] });
      const note = open(bouto, 'ぼうと').querySelector('.km-tag-kana') as HTMLElement;
      expect(note.textContent).toBe('normally written 暴徒');
      expect(note.classList.contains('km-tag-warn')).toBe(true);
    });

    it('marks a kanji word that is commonly written in kana as such', () => {
      const naru = entry({ headword: '成る', reading: 'なる', freq: 6705, kanaFreq: 16, senses: [{ pos: [], glosses: ['to become'], misc: [UK] }] });
      const note = open(naru, 'なる').querySelector('.km-tag-kana') as HTMLElement;
      expect(note.textContent).toBe('usually written in kana');
      expect(note.classList.contains('km-tag-warn')).toBe(false);
    });

    it('no kana note when the subtitle had the kanji', () => {
      expect(open(entry({ headword: '暴徒', reading: 'ぼうと', freq: 21617 }), '暴徒').querySelector('.km-tag-kana')).toBeNull();
    });
  });

  it('says what happened to the card when it is not in Anki yet', async () => {
    const { root, popup } = setup();
    popup.open([result(entry())], anchor, handlers({ addedLabel: '✓ Waiting to send' }));
    root.querySelector<HTMLButtonElement>('.km-add')!.click();
    await flush();
    expect(root.querySelector('.km-add')!.textContent).toBe('✓ Waiting to send');
  });
});
