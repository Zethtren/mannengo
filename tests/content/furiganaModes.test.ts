import { describe, it, expect, vi } from 'vitest';
vi.mock('webextension-polyfill', () => ({ default: { runtime: {} } }));
import { Overlay } from '../../src/content/overlay';
import { extractFurigana } from '../../src/subtitles/inlineFurigana';
import { DEFAULT_SETTINGS, type Settings } from '../../src/shared/settings';

const cue = extractFurigana({ start: 0, end: 1, text: '私は標的(ターゲット)だ' });
const SEGS = [
  { start: 0, end: 1, word: true, ruby: [{ start: 0, end: 1, reading: 'わたし' }] }, { start: 1, end: 2, word: true },
  { start: 2, end: 4, word: true, ruby: [{ start: 2, end: 4, reading: 'ひょうてき' }] }, { start: 4, end: 5, word: true },
];
const make = (furigana: Settings['furigana']) => {
  const o = new Overlay(document.createElement('div').attachShadow({ mode: 'open' }), { ...DEFAULT_SETTINGS, furigana });
  o.show(cue);
  return { o, html: () => o.element.firstElementChild!.innerHTML };
};
const TARGET = '<ruby>標的<rt>ターゲット</rt></ruby>';

describe('furigana setting', () => {
  it('defaults to provided', () => { expect(DEFAULT_SETTINGS.furigana).toBe('provided'); });
  it('off shows none, and still drops the brackets', () => {
    const { o, html } = make('off'); o.setSegments(cue, SEGS);
    expect(html()).toBe('私は標的だ');
  });
  it('provided shows only what the file wrote', () => {
    const { o, html } = make('provided'); o.setSegments(cue, SEGS);
    expect(html()).toBe(`私は${TARGET}だ`);
  });
  it("all adds the dictionary's readings; the file's own win", () => {
    const { o, html } = make('all');
    expect(html()).toBe(`私は${TARGET}だ`); // until the words are known
    o.setSegments(cue, SEGS);
    expect(html()).toBe(`<ruby>私<rt>わたし</rt></ruby>は${TARGET}だ`);
  });
  it('switching applies to the line on screen', () => {
    const { o, html } = make('off'); o.setSegments(cue, SEGS);
    o.applySettings({ ...DEFAULT_SETTINGS, furigana: 'all' });
    expect(html()).toContain('わたし');
  });
  it('words that arrive for an earlier line are ignored', () => {
    const { o, html } = make('all'); o.show({ start: 2, end: 3, text: '次の行' }); o.setSegments(cue, SEGS);
    expect(html()).toBe('次の行');
  });
});
