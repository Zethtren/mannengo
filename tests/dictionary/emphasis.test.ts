import { describe, it, expect } from 'vitest';
import type { DictEntry } from '../../src/shared/types';
import { shardOf, entryChunkOf } from '../../src/shared/dictFormat';
import { lookup } from '../../src/dictionary/lookup';
import { segment } from '../../src/dictionary/segment';
import { collapseEmphaticSequences, elongationVariants } from '../../src/dictionary/emphasis';
import type { ShardLoader } from '../../src/dictionary/shardLoader';

const INT = 'interjection (kandoushi)';
const NOUN = 'noun (common) (futsuumeishi)';
const ADJ = 'adjective (keiyoushi)';
type E = DictEntry & { forms: string[] };
const entry = (id: number, headword: string, reading: string, pos: string, forms: string[] = [], more: Partial<DictEntry> = {}): E =>
  ({ id, headword, reading, senses: [{ pos: [pos], glosses: [headword], misc: [] }], definitionsJa: [], pitch: [], common: false, forms, ...more });

function loaderOf(entries: E[]): ShardLoader {
  const terms = new Map<number, Record<string, number[]>>();
  const chunks = new Map<number, Record<number, DictEntry>>();
  for (const e of entries) {
    for (const t of new Set([e.headword, e.reading, ...e.forms])) {
      const rec = terms.get(shardOf(t)) ?? {};
      (rec[t] ??= []).push(e.id);
      terms.set(shardOf(t), rec);
    }
    const c = entryChunkOf(e.id);
    chunks.set(c, { ...(chunks.get(c) ?? {}), [e.id]: e });
  }
  return { async terms(s) { return terms.get(s) ?? {}; }, async entries(c) { return chunks.get(c) ?? {}; } };
}

const dict = loaderOf([
  entry(1, 'うぉー', 'うぉー', INT, ['うおー']),
  entry(2, '魚', 'さかな', NOUN, ['うお'], { common: true, freq: 1885, kanaFreq: 24391, pitch: [0], altReadings: [{ reading: 'うお', pitch: [2] }] }),
  entry(3, 'お', 'お', 'prefix', [], { freq: 59, kanaFreq: 59 }),
  entry(4, 'おお', 'おお', INT, ['おー'], { freq: 733, kanaFreq: 733 }),
  entry(5, '大きい', 'おおきい', ADJ, [], { common: true, freq: 300, kanaFreq: 4000 }),
  entry(6, 'きゃっ', 'きゃっ', INT, ['キャー', 'きゃあ']),
  entry(7, '凄い', 'すごい', ADJ, [], { common: true, freq: 200, kanaFreq: 90 }),
  entry(8, 'カー', 'カー', NOUN, ['かー'], { freq: 9000 }),
  entry(9, 'か', 'か', 'particle', [], { freq: 20, kanaFreq: 20 }),
  entry(10, 'あ', 'あ', INT, [], { freq: 100, kanaFreq: 100 }),
  entry(11, '行く', 'いく', 'Godan verb - Iku/Yuku special class', [], { common: true, freq: 44, kanaFreq: 65 }),
  entry(12, '居る', 'いる', 'Ichidan verb', [], { common: true, freq: 5, kanaFreq: 3 }),
]);
const words = async (text: string) => (await segment(text, (t) => lookup(t, dict))).map((s) => text.slice(s.start, s.end));
const first = async (text: string) => (await lookup(text, dict))[0];

describe('drawn-out interjections', () => {
  it.each([['うおお〜！', 'うおお〜'], ['うおお～！', 'うおお～'], ['うおおお！', 'うおおお'], ['うぉぉぉ！', 'うぉぉぉ'], ['うおー！', 'うおー'], ['ウオオオ！', 'ウオオオ']])(
    '%s is one word, "woah", not fish', async (text, word) => {
      expect((await words(text))[0]).toBe(word);
      const r = await first(text);
      expect([r.matchedText, r.entries[0].headword]).toEqual([word, 'うぉー']);
    });

  it('finds interjections whose long form is only listed in katakana', async () => {
    expect((await first('きゃああああ')).entries[0].headword).toBe('きゃっ');
  });

  it('leaves ordinary words alone', async () => {
    expect(await words('おおきい')).toEqual(['おおきい']);
    expect((await first('おおきい')).entries[0].headword).toBe('大きい');
    expect((await first('おお')).entries[0].headword).toBe('おお');
  });

  it('only ever matches interjections: かああ is not カー "car"', async () => {
    expect((await lookup('かああ', dict)).flatMap((r) => r.entries.map((e) => e.headword))).not.toContain('カー');
  });

  it('a wave dash still ends any other word', async () => {
    expect((await words('すごい〜'))).toEqual(['すごい', '〜']);
  });

  it('elongationVariants returns nothing when no vowel is drawn out', () => {
    for (const t of ['うお', 'すごい', 'さかな', '魚', 'ー']) expect(elongationVariants(t)).toEqual([]);
    expect(elongationVariants('うおお〜')).toContain('うおー');
  });
});

describe('emphatic っ and ー (Yomitan collapseEmphaticSequences)', () => {
  it('collapses inside the word and leaves the ends alone', () => {
    expect(collapseEmphaticSequences('すっっごーーい', false)).toBe('すっごーい');
    expect(collapseEmphaticSequences('すっっごーーい', true)).toBe('すごい');
    expect(collapseEmphaticSequences('っすごーー', true)).toBe('っすごーー');
    expect(collapseEmphaticSequences('ーー', true)).toBe('ーー');
  });

  it('すっっごーーい finds 凄い', async () => {
    expect(await words('すっっごーーい')).toEqual(['すっっごーーい']);
    expect((await first('すっっごーーい')).entries[0].headword).toBe('凄い');
  });

  it('is only a fallback: いった is 行った, never いた', async () => {
    const full = (await lookup('いった', dict)).filter((r) => r.matchedText === 'いった');
    expect(full.map((r) => r.dictionaryForm)).toEqual(['いく']);
  });
});

describe('kana matching an alternate reading', () => {
  it('uses that reading with its own rank and pitch, not those of the main reading', async () => {
    const e = (await first('うお')).entries[0];
    expect([e.headword, e.reading, e.freq, e.kanaFreq, e.pitch]).toEqual(['魚', 'うお', undefined, undefined, [2]]);
  });
  it('keeps the main reading for kanji, for its own kana, and in katakana', async () => {
    for (const t of ['魚', 'さかな', 'サカナ']) expect((await first(t)).entries[0]).toMatchObject({ reading: 'さかな', freq: 1885 });
  });
  it('does not modify the cached dictionary entry', async () => {
    await lookup('うお', dict);
    expect((await first('魚')).entries[0]).toMatchObject({ reading: 'さかな', freq: 1885, pitch: [0] });
  });
});

describe('splitting: regressions found on real sentences', () => {
  const line = loaderOf([
    entry(1, '本当', 'ほんとう', NOUN, ['ほんと'], { common: true, freq: 90, kanaFreq: 150, altReadings: [{ reading: 'ほんと', pitch: [] }] }),
    entry(2, '本', 'ほん', NOUN, [], { freq: 400, kanaFreq: 9000 }),
    entry(3, 'と', 'と', 'particle', [], { freq: 5, kanaFreq: 5 }),
    entry(4, 'そうですね', 'そうですね', 'expression', [], { freq: 1397, kanaFreq: 1397 }),
    entry(5, 'そうです', 'そうです', 'expression', [], { freq: 60, kanaFreq: 60 }),
    entry(6, 'ね', 'ね', INT, ['ねー'], { freq: 19, kanaFreq: 19 }),
    entry(7, 'サッカー', 'サッカー', NOUN, [], { freq: 5000, kanaFreq: 5000 }),
    entry(8, '酒屋', 'さかや', NOUN, [], { freq: 22071, kanaFreq: 83446 }),
    entry(9, 'や', 'や', 'particle', [], { freq: 50, kanaFreq: 50 }),
    entry(10, 'は', 'は', 'particle', [], { freq: 2, kanaFreq: 2 }),
    entry(11, 'ツユ', 'ツユ', NOUN, [], { freq: 20000, kanaFreq: 20000 }),
    entry(12, 'ハツユ', 'ハツユ', NOUN, [], { freq: 100, kanaFreq: 100 }),
    entry(13, '魚', 'さかな', NOUN, ['うお'], { freq: 1885, kanaFreq: 24391, altReadings: [{ reading: 'うお', pitch: [] }] }),
    entry(14, 'うぉー', 'うぉー', INT, ['うおー']),
    entry(15, 'お', 'お', 'prefix', [], { freq: 59, kanaFreq: 59 }),
  ]);
  it.each([
    ['ほんとだ', ['ほんと', 'だ']],                    // an unranked reading of a common word is still likely
    ['そうですね〜', ['そうですね', '〜']],            // 〜 doesn't pull ね off the word before it
    ['サッカーや', ['サッカー', 'や']],               // not サカヤ (酒屋) by dropping ッ and ー
    ['はツユ', ['は', 'ツユ']],                      // only all-hiragana text is tried in katakana
    ['うおお〜！', ['うおお〜', '！']],
  ])('%s', async (text, words) => {
    expect((await segment(text, (t) => lookup(t, line))).map((s) => text.slice(s.start, s.end))).toEqual(words);
  });
  it('the estimate for an unranked reading is never shown as its rank', async () => {
    expect((await lookup('ほんと', line))[0].entries[0]).toMatchObject({ reading: 'ほんと', freq: undefined, kanaFreq: undefined });
  });
});

describe('splitting: found in review', () => {
  const spoken = loaderOf([
    entry(1, 'まあ', 'まあ', INT, ['まー'], { freq: 300, kanaFreq: 300 }),
    entry(2, '貴方', 'あなた', NOUN, [], { freq: 100, kanaFreq: 60 }),
    entry(3, '鉈', 'なた', NOUN, [], { freq: 20000, kanaFreq: 60000 }),
    entry(4, '駄目', 'だめ', NOUN, [], { freq: 150, kanaFreq: 120 }),
    entry(5, 'だ', 'だ', 'copula', [], { freq: 3, kanaFreq: 3 }),
    entry(6, 'メー', 'メー', NOUN, [], { freq: 30000, kanaFreq: 30000 }),
    entry(7, 'ありがとう', 'ありがとう', INT, ['ありがと'], { freq: 100, kanaFreq: 100 }),
    entry(8, 'ガトー', 'ガトー', NOUN, [], { freq: 40000, kanaFreq: 40000 }),
    entry(9, '有る', 'ある', "Godan verb with 'ru' ending (irregular verb)", [], { freq: 20, kanaFreq: 10 }),
    entry(10, 'ラーメン', 'ラーメン', NOUN),
    entry(11, 'ラ', 'ラ', NOUN, [], { freq: 3000, kanaFreq: 3000 }),
    entry(12, 'メン', 'メン', NOUN, [], { freq: 3000, kanaFreq: 3000 }),
  ]);
  it.each([
    ['まああなた', ['まあ', 'あなた']],   // the drawn-out まああ doesn't take あ from あなた
    ['まあああ！', ['まあああ', '！']],
    ['だめー', ['だめ', 'ー']],           // not だ + メー
    ['だめー〜', ['だめ', 'ー', '〜']],
    ['ありがとー', ['ありがと', 'ー']],   // not あり + ガトー
    ['ありがとーあなた', ['ありがと', 'ー', 'あなた']],
    ['まーなた', ['まー', 'なた']],       // ー before more kana isn't free
    ['ラーメン', ['ラーメン']],           // ー inside katakana is part of the word, never cheap to drop
  ])('%s', async (text, words) => {
    expect((await segment(text, (t) => lookup(t, spoken))).map((s) => text.slice(s.start, s.end))).toEqual(words);
  });
  it('a drawn-out match does not hide the same entry as written', async () => {
    expect((await lookup('まああなた', spoken)).map((r) => r.matchedText)).toEqual(expect.arrayContaining(['まああ', 'まあ']));
  });
  it('loads nothing extra for respellings when the text as written matches', async () => {
    let loads = 0;
    const counting: ShardLoader = { terms: (s) => { loads++; return dict.terms(s); }, entries: (c) => dict.entries(c) };
    await lookup('か', counting);
    expect(loads).toBe(1);
  });
});
