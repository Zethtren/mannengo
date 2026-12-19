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
  it('splits a line greedily into words, left to right', async () => {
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
