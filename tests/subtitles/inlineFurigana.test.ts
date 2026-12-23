import { describe, it, expect } from 'vitest';
import { collectReadings, extractFurigana, reuseReadings } from '../../src/subtitles/inlineFurigana';
import { CueStore } from '../../src/subtitles/cueStore';

/** "text|base=reading ..." so cases stay readable. */
const show = (t: string) => {
  const { text, ruby } = extractFurigana({ start: 0, end: 1, text: t });
  return [text, ...(ruby ?? []).map((r) => `${text.slice(r.start, r.end)}=${r.reading}`)].join('|');
};

describe('furigana written in brackets', () => {
  it.each([
    ['撫子(なでしこ)だよ', '撫子だよ|撫子=なでしこ'],
    ['私は撫子（なでしこ）', '私は撫子|撫子=なでしこ'],
    ['標的《ターゲット》を発見', '標的を発見|標的=ターゲット'],
    ['伊豆(いず)と富士(ふじ)', '伊豆と富士|伊豆=いず|富士=ふじ'],
    ['承(うけたまわ)りました', '承りました|承=うけたまわ'],
    ['食べ物(たべもの)', '食べ物|食=た|物=もの'],
    ['お母さん(おかあさん)が', 'お母さんが|母=かあ'],
    ['飼い犬(かいいぬ)', '飼い犬|飼い犬=かいいぬ'],
    ['山の上(うえ)', '山の上|上=うえ'],
    ['これは母(はは)です', 'これは母です|母=はは'],
    ['佐々木(ささき)\n一ヶ月(いっかげつ)', '佐々木\n一ヶ月|佐々木=ささき|一ヶ月=いっかげつ'],
  ])('%s', (input, out) => { expect(show(input)).toBe(out); });

  it.each(['（なでしこ）わあ！', '（リン）\n撫子', '撫子\n（リン）', '行く？（リン）うん', '撫子(笑い)', 'なでしこ(リン)', '撫子ちゃん(なでしこ)', '撫子()', '（撫子）', 'NHK(エヌエイチケー)'])(
    'leaves %s alone: speaker names, sounds and other brackets', (t) => { expect(show(t)).toBe(t); });

  it('ignores readings too short or too long for the kanji', () => {
    expect(show('都庁舎(と)')).toBe('都庁舎(と)');
    expect(show('木(あいうえおかきくけこ)')).toBe('木(あいうえおかきくけこ)');
  });

  it('CueStore applies it to loaded and live cues, and leaves other cues untouched', () => {
    const plain = { start: 5, end: 6, text: '猫' };
    const s = new CueStore([{ start: 0, end: 1, text: '撫子(なでしこ)' }, plain]);
    expect(s.at(0)).toEqual({ start: 0, end: 1, text: '撫子', ruby: [{ start: 0, end: 2, reading: 'なでしこ' }] });
    expect(s.at(5)).toBe(plain);
    const a = s.push({ start: 8, end: 9, text: '伊豆(いず)' });
    expect(s.push({ start: 9, end: 10, text: '伊豆(いず)' })).toBe(a); // still recognised as the same caption
    expect(a.text).toBe('伊豆');
  });
});

describe("reusing a file's readings", () => {
  const cues = ['善逸(ぜんいつ)！', '夜神月(やがみらいと)', '本人(ほんにん)', '絶対(ぜってえ)', '祓(はら)う'].map((text, i) => extractFurigana({ start: i, end: i + 1, text }));
  const known = collectReadings(cues);
  const reuse = (text: string, segs: [number, number, boolean?][]) => reuseReadings(text, known, segs.map(([start, end, name]) => ({ start, end, word: true, ...(name ? { name } : {}) }))).map((r) => r.reading);
  it('keeps whole words only', () => { expect([...known.keys()]).toEqual(['善逸', '夜神月', '本人', '絶対']); });
  it('covers names the dictionaries split up or misread', () => {
    expect(reuse('善逸だ', [[0, 1], [1, 2], [2, 3]])).toEqual(['ぜんいつ']);
    expect(reuse('夜神月だ', [[0, 2, true], [2, 3], [3, 4]])).toEqual(['やがみらいと']);
  });
  it('never changes a dictionary word or cuts one', () => {
    expect(reuse('絶対だ', [[0, 2], [2, 3]])).toEqual([]);
    expect(reuse('日本人だ', [[0, 3], [3, 4]])).toEqual([]);
  });
  it('CueStore collects them', () => { expect(new CueStore(cues).readings().get('善逸')).toBe('ぜんいつ'); });
});
