import { describe, it, expect } from 'vitest';
import type { DictEntry } from '../../src/shared/types';
import { shardOf, entryChunkOf } from '../../src/shared/dictFormat';
import { lookup } from '../../src/dictionary/lookup';
import type { ShardLoader } from '../../src/dictionary/shardLoader';

function entry(id: number, headword: string, reading: string, pos: string[], common = false): DictEntry {
  return { id, headword, reading, senses: [{ pos, glosses: [headword], misc: [] }], definitionsJa: [], pitch: [], common };
}

const V1 = 'Ichidan verb';
const NOUN = 'noun (common) (futsuumeishi)';
const ENTRIES: DictEntry[] = [
  entry(1, '食べる', 'たべる', [V1], true),
  entry(2, '見る', 'みる', [V1], true),
  entry(300, '見る', 'みる', [NOUN]), // fake noun-only homograph, in a different chunk
  entry(4, '行く', 'いく', ['Godan verb - Iku/Yuku special class'], true),
  entry(5, '静か', 'しずか', ['adjectival nouns or quasi-adjectives (keiyodoshi)'], true),
  entry(6, '高い', 'たかい', ['adjective (keiyoushi)'], true),
  entry(7, '食べ', 'たべ', [NOUN]), // shorter prefix match
  entry(8, 'テレビ', 'テレビ', [NOUN], true),
  entry(9, '見', 'み', [NOUN]),
  entry(10, '見た目', 'みため', [NOUN], true),
  entry(11, '見る', 'みる', ["Godan verb with 'ru' ending"]), // uncommon v5 homograph
];

function fakeLoader(entries: DictEntry[]): ShardLoader {
  const terms = new Map<number, Record<string, number[]>>();
  const chunks = new Map<number, Record<number, DictEntry>>();
  const add = (key: string, id: number) => {
    const rec = terms.get(shardOf(key)) ?? {};
    const list = (rec[key] ??= []);
    if (!list.includes(id)) list.push(id);
    terms.set(shardOf(key), rec);
  };
  for (const e of entries) {
    add(e.headword, e.id);
    add(e.reading, e.id);
    const c = entryChunkOf(e.id);
    chunks.set(c, { ...(chunks.get(c) ?? {}), [e.id]: e });
  }
  return {
    async terms(shard) { return terms.get(shard) ?? {}; },
    async entries(chunk) { return chunks.get(chunk) ?? {}; },
  };
}

const fake = fakeLoader(ENTRIES);
const ids = (r: { entries: DictEntry[] }) => r.entries.map((e) => e.id);

describe('lookup', () => {
  it('finds the longest inflected match first', async () => {
    const res = await lookup('食べたいけど', fake);
    expect(res[0].matchedText).toBe('食べたい');
    expect(res[0].dictionaryForm).toBe('食べる');
    expect(res[0].reasons).toEqual(['-たい']);
    expect(ids(res[0])).toEqual([1]);
    expect(res.map((r) => r.matchedText)).toContain('食べ');
    const lens = res.map((r) => r.matchedText.length);
    expect([...lens].sort((a, b) => b - a)).toEqual(lens);
  });

  it('normalises katakana to hiragana for reading lookup', async () => {
    const res = await lookup('タベル', fake);
    expect(res[0].matchedText).toBe('タベル');
    expect(ids(res[0])).toContain(1);
  });

  it('still finds katakana headwords as written', async () => {
    const res = await lookup('テレビを', fake);
    expect(res[0].matchedText).toBe('テレビ');
    expect(ids(res[0])).toEqual([8]);
  });

  it('normalises halfwidth katakana and reports the original surface text', async () => {
    const res = await lookup('ﾃﾚﾋﾞだ', fake);
    expect(res[0].matchedText).toBe('ﾃﾚﾋﾞ');
    expect(ids(res[0])).toEqual([8]);
  });

  it('returns [] for punctuation', async () => {
    expect(await lookup('。、！', fake)).toEqual([]);
  });

  it('returns [] for Latin text', async () => {
    expect(await lookup('hello', fake)).toEqual([]);
  });

  it('returns [] when scan text starts with punctuation even if Japanese follows', async () => {
    expect(await lookup('「食べる', fake)).toEqual([]);
  });

  it('returns [] when nothing matches', async () => {
    expect(await lookup('ぬぬぬ', fake)).toEqual([]);
  });

  it('rejects deinflections that fail the POS check', async () => {
    const res = await lookup('見た', fake);
    const all = res.flatMap(ids);
    expect(all).toContain(2);
    expect(all).not.toContain(300); // noun-only 見る must not match a -た deinflection
    expect(all).not.toContain(11); // godan 見る would inflect to 見った, not 見た
    const viaPast = res.find((r) => r.matchedText === '見た' && r.dictionaryForm === '見る');
    expect(viaPast?.reasons).toEqual(['-た']);
    expect(viaPast && ids(viaPast)).toEqual([2]);
  });

  it('accepts uninflected text for any POS, common first', async () => {
    const res = await lookup('見る', fake);
    expect(res[0].matchedText).toBe('見る');
    expect(res[0].reasons).toEqual([]);
    expect(ids(res[0])).toEqual([2, 300, 11]); // common first, otherwise index order
  });

  it('validates i-adjective, na-adjective and iku-verb deinflections', async () => {
    expect((await lookup('高くて', fake))[0]).toMatchObject({ matchedText: '高くて', dictionaryForm: '高い' });
    expect((await lookup('静かな', fake))[0]).toMatchObject({ matchedText: '静かな', dictionaryForm: '静か' });
    expect((await lookup('行かなかった', fake))[0]).toMatchObject({ matchedText: '行かなかった', dictionaryForm: '行く' });
  });

  it('does not repeat an entry already shown for a longer match', async () => {
    const res = await lookup('見た目', fake);
    expect(res[0].matchedText).toBe('見た目');
    const all = res.flatMap(ids);
    expect(new Set(all).size).toBe(all.length);
  });

  it('respects maxLen', async () => {
    const res = await lookup('食べたいけど', fake, 2);
    expect(res[0].matchedText).toBe('食べ');
  });
});

describe('lookup: kana word boundaries (reading-only matches of kanji words rank last)', () => {
  const PRT = 'particle';
  const uk = (e: DictEntry): DictEntry => ({ ...e, senses: e.senses.map((s) => ({ ...s, misc: ['word usually written using kana alone'] })) });
  const fake = fakeLoader([
    entry(100, 'の', 'の', [PRT], true),
    entry(101, '鋸', 'のこ', [NOUN]),                 // only reachable through its reading
    entry(102, 'は', 'は', [PRT], true),
    entry(103, '羽', 'は', [NOUN], true),             // common kanji word, read は
    entry(104, 'に', 'に', [PRT], true),
    entry(105, '担う', 'になう', ["Godan verb with 'u' ending"], true),
    uk(entry(106, '成る', 'なる', ["Godan verb with 'ru' ending"], true)),
    entry(107, '猫', 'ねこ', [NOUN], true),
  ]);

  it('a particle beats a longer reading-only match (の vs 鋸 のこ)', async () => {
    const res = await lookup('のことが', fake);
    expect(res[0].matchedText).toBe('の');
    expect(ids(res[0])).toEqual([100]);
    expect(res.flatMap(ids)).toContain(101); // still offered, just later
  });

  it('a kana-headword entry beats a kanji word with the same reading (は vs 羽)', async () => {
    const res = await lookup('は', fake);
    expect(ids(res[0])).toEqual([102]);
    expect(res.flatMap(ids)).toEqual([102, 103]);
  });

  it('に in になった is the particle, not 担う', async () => {
    const res = await lookup('になった', fake);
    expect(res[0].matchedText).toBe('に');
  });

  it('"usually kana" words still win at full length (なった → 成る)', async () => {
    const res = await lookup('なった', fake);
    expect(res[0].matchedText).toBe('なった');
    expect(ids(res[0])).toEqual([106]);
  });

  it('kanji text is unaffected', async () => {
    const res = await lookup('猫が', fake);
    expect(ids(res[0])).toEqual([107]);
  });
});

describe('lookup: which "usually kana" words count as kana-written', () => {
  const UK = 'word usually written using kana alone';
  const withMisc = (e: DictEntry, misc: string[][]): DictEntry => ({ ...e, senses: misc.map((m, i) => ({ pos: e.senses[0].pos, glosses: [`g${i}`], misc: m })) });
  const fake = fakeLoader([
    entry(200, 'の', 'の', ['particle'], true),
    withMisc(entry(201, '鋸', 'のこ', [NOUN]), [[UK]]),                      // rare uk word
    entry(202, 'いけない', 'いけない', ['adjective (keiyoushi)'], true),
    withMisc(entry(203, '行く', 'いく', ['Godan verb - Iku/Yuku special class'], true), [[], [UK]]), // only a minor sense uk
  ]);

  it('a rare "usually kana" word does not beat a particle', async () => {
    expect((await lookup('のこと', fake))[0].matchedText).toBe('の');
  });

  it('a word with only a minor kana sense ranks after a kana word', async () => {
    const res = await lookup('いけない', fake);
    expect(ids(res[0])).toEqual([202]);
  });
});

describe('lookup: Yomitan-style ranking with JPDB frequency', () => {
  const IKU = 'Godan verb - Iku/Yuku special class';
  const V5U = "Godan verb with 'u' ending";
  const withFreq = (e: DictEntry, freq?: number): DictEntry => (freq === undefined ? e : { ...e, freq });

  it('行った ranks 行く (more frequent) before 行う', async () => {
    const fake = fakeLoader([
      withFreq(entry(400, '行う', 'おこなう', [V5U], true), 361),
      withFreq(entry(401, '行く', 'いく', [IKU], true), 44),
    ]);
    const res = await lookup('行った', fake);
    expect(res[0].matchedText).toBe('行った');
    expect(res[0].dictionaryForm).toBe('行く');
    expect(res.filter((r) => r.matchedText === '行った').map((r) => r.dictionaryForm)).toEqual(['行く', '行う']);
  });

  it('orders entries inside a group by frequency, unknown frequency last, then common', async () => {
    const fake = fakeLoader([
      entry(500, '見る', 'みる', ['Ichidan verb'], true),        // no freq
      withFreq(entry(501, '見る', 'みる', ['Ichidan verb']), 30), // uncommon but frequent
      withFreq(entry(502, '見る', 'みる', ['Ichidan verb'], true), 900),
    ]);
    const res = await lookup('見る', fake);
    expect(ids(res[0])).toEqual([501, 502, 500]);
  });

  it('an exact headword match beats a more frequent reading match', async () => {
    const fake = fakeLoader([
      // common "usually kana" word, so the same tier as いる; matched only through its reading
      { ...withFreq(entry(600, '居る', 'いる', ['Ichidan verb'], true), 5), senses: [{ pos: ['Ichidan verb'], glosses: ['x'], misc: ['word usually written using kana alone'] }] },
      withFreq(entry(601, 'いる', 'いる', ['Ichidan verb']), 5000),
    ]);
    const res = await lookup('いる', fake);
    expect(ids(res[0])).toEqual([601, 600]);
  });

  it('fewer deinflection reasons still beat frequency', async () => {
    const fake = fakeLoader([
      withFreq(entry(700, '見', 'み', [NOUN]), 9000),
      withFreq(entry(701, '見る', 'みる', ['Ichidan verb'], true), 10),
    ]);
    const res = await lookup('見', fake);
    expect(res[0].dictionaryForm).toBe('見');
    expect(res[0].reasons).toEqual([]);
  });

  it('frequency does not lift a reading-only kanji match above a particle', async () => {
    const fake = fakeLoader([
      withFreq(entry(800, 'の', 'の', ['particle'], true), 1),
      withFreq(entry(801, '鋸', 'のこ', [NOUN]), 2), // absurdly frequent: still weak tier
    ]);
    expect((await lookup('のこと', fake))[0].matchedText).toBe('の');
  });
});
