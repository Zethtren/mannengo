import { describe, it, expect } from 'vitest';
import type { DictEntry, LookupResult } from '../../src/shared/types';
import { segment } from '../../src/dictionary/segment';

// A tiny longest-match "dictionary": the segmenter only needs lookup()'s top matchedText.
const WORDS = ['学校', '学', '校', 'に', '行った', '行', '猫', 'が', '好き'];
const fakeLookup = async (text: string): Promise<LookupResult[]> => {
  const hits = WORDS.filter((w) => text.startsWith(w)).sort((a, b) => b.length - a.length);
  return hits.map((w) => ({ matchedText: w, dictionaryForm: w, reasons: [], entries: [{ id: 1 } as DictEntry] }));
};

describe('segment', () => {
  it('splits a line into words', async () => {
    const segs = await segment('学校に行った', fakeLookup);
    expect(segs.map((s) => '学校に行った'.slice(s.start, s.end))).toEqual(['学校', 'に', '行った']);
    expect(segs.every((s) => s.word)).toBe(true);
  });

  it('marks unknown characters and punctuation as non-words, one character each', async () => {
    const text = '猫、ABが好き';
    const segs = await segment(text, fakeLookup);
    expect(segs.map((s) => [text.slice(s.start, s.end), s.word])).toEqual([
      ['猫', true], ['、', false], ['A', false], ['B', false], ['が', true], ['好き', true],
    ]);
  });

  it('covers the whole text including newlines', async () => {
    const text = '猫\nが';
    const segs = await segment(text, fakeLookup);
    expect(segs[segs.length - 1].end).toBe(text.length);
    expect(segs.find((s) => text.slice(s.start, s.end) === '\n')?.word).toBe(false);
  });
});

describe('segment: picks the most likely split by word frequency (not greedy longest match)', () => {
  // [surface, headword, freq, kanaFreq, reasons]
  type W = [string, string, number | undefined, number | undefined, number?];
  const dict = (words: W[]) => async (text: string): Promise<LookupResult[]> =>
    words.filter(([s]) => text.startsWith(s))
      .sort((a, b) => b[0].length - a[0].length)
      .map(([s, h, freq, kanaFreq, r = 0]) => ({
        matchedText: s, dictionaryForm: h, reasons: Array(r).fill('x'),
        entries: [{ id: 1, headword: h, reading: s, senses: [{ pos: [], glosses: [], misc: [] }], definitionsJa: [], pitch: [], common: true, freq, kanaFreq } as DictEntry],
      }));
  const split = async (text: string, words: W[]) => (await segment(text, dict(words))).map((s) => text.slice(s.start, s.end));

  it('どろぼうと → どろぼう | と (thief + and), not ど | ろ | ぼうと', async () => {
    expect(await split('どろぼうと', [
      ['どろぼう', '泥棒', 5263, 41700], ['ど', 'ど', 1598, 1598], ['ろ', 'ろ', 227768, 227768],
      ['ぼうと', '暴徒', 21617, 44991], ['ぼう', '棒', 3000, 30000], ['と', 'と', 5, 5],
    ])).toEqual(['どろぼう', 'と']);
  });

  it('になった → に | なった, not 担った', async () => {
    expect(await split('になった', [
      ['になった', '担う', 5403, 14382, 1], ['に', 'に', 3, 3], ['なった', '成る', 6705, 16, 1],
    ])).toEqual(['に', 'なった']);
  });

  it('のことが → の | こと | が, not のこ (鋸)', async () => {
    expect(await split('のことが', [
      ['のこ', '鋸', 28611, undefined], ['の', 'の', 1, 1], ['こと', '事', 497, 15], ['と', 'と', 5, 5], ['が', 'が', 7, 7],
    ])).toEqual(['の', 'こと', 'が']);
  });

  it('keeps a common compound whole rather than splitting it', async () => {
    expect(await split('学校に', [['学校', '学校', 300, undefined], ['学', '学', 4000, undefined], ['校', '校', 9000, undefined], ['に', 'に', 3, 3]]))
      .toEqual(['学校', 'に']);
  });
});
