// @vitest-environment happy-dom
// Morae and pitch tables from Yomitan, and how the popup shows divided furigana.
import { describe, it, expect, vi } from 'vitest';
vi.mock('webextension-polyfill', () => ({ default: { runtime: { sendMessage: vi.fn() } } }));
import { furigana, isMoraPitchHigh, kanaMorae } from '../../src/content/popup';
import * as util from '../fixtures/yomitan/japaneseUtil';

const html = (h: string, r: string) => { const d = document.createElement('div'); d.append(furigana(h, r)); return d.innerHTML; };

describe('Yomitan: morae and pitch', () => {
  it.each(util.kanaMorae)('%s → %o', (text, morae) => { expect(kanaMorae(text)).toEqual(morae); });
  it.each(util.moraPitchHigh)('%o → %s', ([i, downstep], high) => { expect(isMoraPitchHigh(i, downstep)).toBe(high); });
  it('small kana join their mora, っ ん ー do not', () => {
    expect(kanaMorae('シュークリーム')).toEqual(['シュ', 'ー', 'ク', 'リ', 'ー', 'ム']);
    expect(kanaMorae('うぉー')).toEqual(['うぉ', 'ー']);
  });
});

describe('popup furigana', () => {
  it('puts each reading over its own kanji', () => {
    expect(html('食べ物', 'たべもの')).toBe('<ruby>食<rt>た</rt></ruby>べ<ruby>物<rt>もの</rt></ruby>');
  });
  it('leaves kana bare, even when the reading writes it in the other kana', () => {
    expect(html('スズメの涙', 'すずめのなみだ')).toBe('スズメの<ruby>涙<rt>なみだ</rt></ruby>');
    expect(html('うぉー', 'うぉー')).toBe('うぉー');
  });
  it('covers the whole word when the split is ambiguous', () => {
    expect(html('飼い犬', 'かいいぬ')).toBe('<ruby>飼い犬<rt>かいいぬ</rt></ruby>');
  });
});
