import { describe, it, expect } from 'vitest';
import { readFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
// @ts-expect-error plain .mjs build scripts
import { convertJmdict } from '../../scripts/dict/jmdict.mjs';
// @ts-expect-error plain .mjs build scripts
import { parseAccents } from '../../scripts/dict/kanjium.mjs';
// @ts-expect-error plain .mjs build scripts
import { parseJaWiktionary } from '../../scripts/dict/wiktionary-ja.mjs';
// @ts-expect-error plain .mjs build scripts
import { parseJpdbFreq, applyFreq } from '../../scripts/dict/jpdb.mjs';
// @ts-expect-error plain .mjs build scripts
import { writeShards, enrichEntries } from '../../scripts/dict/write-shards.mjs';
import { shardOf, entryChunkOf } from '../../src/shared/dictFormat';
import type { DictEntry } from '../../src/shared/types';

const fx = (n: string) => readFileSync(join(__dirname, '../fixtures/dict', n), 'utf8');
const entries = (): DictEntry[] => convertJmdict(JSON.parse(fx('jmdict-mini.json')));

describe('convertJmdict', () => {
  it('converts 食べる', () => {
    const e = entries().find((x) => x.id === 1358280)!;
    expect(e.headword).toBe('食べる');
    expect(e.reading).toBe('たべる');
    expect(e.senses[0].glosses).toContain('to eat');
    expect(e.senses[0].pos).toContain('Ichidan verb');
    expect(e.common).toBe(true);
  });
  it('picks the reading applicable to the headword and handles kana-only words', () => {
    const all = entries();
    expect(all.find((x) => x.headword === '行く')!.reading).toBe('いく');
    const cat = all.find((x) => x.id === 1002940)!;
    expect(cat.headword).toBe('ねこ');
    expect(cat.senses[0].misc).toContain('word usually written using kana alone');
  });

  it('never uses a search-only / rare / outdated kanji spelling as the headword', () => {
    const word = (id: string, kanji: { text: string; tags: string[] }[], kana: string) => ({
      id, kanji: kanji.map((k) => ({ ...k, common: false })),
      kana: [{ text: kana, common: true, tags: [], appliesToKanji: ['*'] }],
      sense: [{ partOfSpeech: ['prt'], misc: [], gloss: [{ text: 'x' }] }],
    });
    const out = convertJmdict({ tags: {}, words: [
      word('1', [{ text: '乃', tags: ['sK'] }, { text: '之', tags: ['sK'] }], 'の'),
      word('2', [{ text: '行けない', tags: ['sK'] }], 'いけない'),
      word('3', [{ text: '燐寸', tags: ['rK'] }, { text: '马', tags: ['oK'] }], 'まっち'),
      word('4', [{ text: '於', tags: ['oK'] }, { text: '於いて', tags: [] }], 'おいて'),
    ] }) as (DictEntry & { forms: string[] })[];
    expect(out.map((e) => [e.headword, e.reading])).toEqual([['の', 'の'], ['いけない', 'いけない'], ['まっち', 'まっち'], ['於いて', 'おいて']]);
    expect(out[0].forms).toEqual(expect.arrayContaining(['乃', '之', 'の'])); // still searchable
  });
});

describe('parseAccents', () => {
  it('keys by headword\\treading', () => {
    const m = parseAccents(fx('accents-mini.txt'));
    expect(m.get('食べる\tたべる')).toEqual([2]);
    expect(m.get('１\tひと')).toEqual([0, 2]);
  });
});

describe('parseJaWiktionary', () => {
  const m = parseJaWiktionary(fx('jawikt-mini.jsonl').split('\n'));
  it('strips markup and ignores non-ja', () => {
    const g = m.get('食べる');
    expect(g[0].length).toBeGreaterThan(0);
    expect(g[0]).not.toContain('[[');
    expect(g[0]).not.toContain("'''");
    expect(g.join('')).not.toContain('{{');
    expect(g.join('')).not.toContain('eat');
    expect(m.has('青')).toBe(false);
  });
  it('caps at 3 glosses', () => expect(m.get('見る')).toHaveLength(3));
});

describe('enrichEntries joins', () => {
  it('a kana-only entry does not inherit glosses of its alternate kana spellings (ろう vs ろ)', () => {
    const e = { id: 9, headword: 'ろう', reading: 'ろう', senses: [], definitionsJa: [] as string[], pitch: [] as number[], common: false, forms: ['ろう', 'ろ'], kanjiForms: [] };
    const [rou] = enrichEntries([e], new Map(), new Map([['ろ', ['六の略']]]));
    expect(rou.definitionsJa).toEqual([]);
  });

  const mk = (id: number, headword: string, reading: string, kanjiForms: string[]) => ({
    id, headword, reading, senses: [], definitionsJa: [], pitch: [], common: true,
    forms: [...kanjiForms, reading], kanjiForms,
  });
  it('kanji entry does not inherit a homophone kana gloss; kana-only entry does', () => {
    const ja = new Map([['はし', ['箸のこと。']]]);
    const [bridge, kanaOnly] = enrichEntries([mk(1, '橋', 'はし', ['橋']), mk(2, 'はし', 'はし', [])], new Map(), ja);
    expect(bridge.definitionsJa).toEqual([]);
    expect(kanaOnly.definitionsJa).toEqual(['箸のこと。']);
  });
  it('matches pitch for katakana readings via hiragana normalisation', () => {
    const [c] = enrichEntries([mk(3, 'コーヒー', 'コーヒー', [])], new Map([['コーヒー\tこーひー', [3]]]), new Map());
    expect(c.pitch).toEqual([3]);
  });
});

describe('JPDB frequency', () => {
  const rows = [
    ['行く', 'freq', { reading: 'いく', frequency: { value: 44, displayValue: '44' } }],
    ['行く', 'freq', { reading: 'いく', frequency: { value: 65, displayValue: '65㋕' } }],
    ['行う', 'freq', { reading: 'おこなう', frequency: { value: 361, displayValue: '361' } }],
    ['いく', 'freq', { value: 65, displayValue: '65㋕' }],
    ['いく', 'freq', { value: 32801, displayValue: '32801㋕' }],
    ['逝く', 'freq', { reading: 'ゆく', frequency: { value: 9000, displayValue: '9000' } }],
    ['コーヒー', 'freq', { value: 3296, displayValue: '3296㋕' }],
    ['珈琲', 'freq', { reading: 'コーヒー', frequency: { value: 50000, displayValue: '50000' } }],
    ['x', 'pitch', { reading: 'x', pitches: [] }],
  ];
  const mk = (id: number, headword: string, reading: string, kanjiForms: string[], kana: string[] = [reading]) => ({
    id, headword, reading, senses: [], definitionsJa: [], pitch: [], common: true,
    forms: [...kanjiForms, ...kana], kanjiForms,
  });

  it('keys reading rows by term+hiragana reading and kana rows by term, keeping the min rank', () => {
    const m = parseJpdbFreq(rows);
    expect(m.get('行く\tいく')).toBe(44);
    expect(m.get('いく')).toBe(65);
    expect(m.get('珈琲\tこーひー')).toBe(50000);
    expect(m.has('x\tx')).toBe(false);
  });

  it('joins kanji entries on spelling+reading and kana entries on bare kana rows only', () => {
    const m = parseJpdbFreq(rows);
    const [iku, okonau, kanaIku, coffee, kanjiNoRow] = applyFreq([
      mk(1, '行く', 'いく', ['行く', '逝く'], ['いく', 'ゆく']),
      mk(2, '行う', 'おこなう', ['行う']),
      mk(3, 'いく', 'いく', []),
      mk(4, 'コーヒー', 'コーヒー', ['珈琲']),     // kana headword (kanji spelling rare)
      mk(5, '生く', 'いく', ['生く']),              // shares the reading いく, no row of its own
    ], m);
    expect(iku.freq).toBe(44);       // 逝く row is reading ゆく, not いく
    expect(okonau.freq).toBe(361);
    expect(kanaIku.freq).toBe(65);
    expect(coffee.freq).toBe(3296);  // bare kana row, not the 珈琲 reading row
    expect(kanjiNoRow.freq).toBeUndefined(); // bare いく must not leak onto a kanji word
  });

  it('keeps the written-in-kana rank (㋕) separately as kanaFreq', () => {
    const m = parseJpdbFreq(rows);
    const [iku, okonau, kanaIku] = applyFreq([
      mk(1, '行く', 'いく', ['行く']), mk(2, '行う', 'おこなう', ['行う']), mk(3, 'いく', 'いく', []),
    ], m);
    expect(iku.kanaFreq).toBe(65);
    expect(okonau.kanaFreq).toBeUndefined(); // fixture has no ㋕ row for 行う
    expect(kanaIku.kanaFreq).toBe(65); // kana headword: same as freq
  });

  it('kana-headword entries join on their headword only, not alternate kana spellings', () => {
    const m = parseJpdbFreq([['ろ', 'freq', { value: 9, displayValue: '9㋕' }], ['ろう', 'freq', { value: 900, displayValue: '900㋕' }]]);
    const [rou] = applyFreq([mk(6, 'ろう', 'ろう', [], ['ろう', 'ろ'])], m);
    expect(rou.freq).toBe(900);
  });
});

describe('writeShards', () => {
  it('writes terms shards and entry chunks', () => {
    const e = enrichEntries(
      entries(),
      parseAccents(fx('accents-mini.txt')),
      parseJaWiktionary(fx('jawikt-mini.jsonl').split('\n')),
    );
    const dir = mkdtempSync(join(tmpdir(), 'dict-'));
    writeShards(e, dir);
    const rd = (p: string) => JSON.parse(readFileSync(join(dir, p), 'utf8'));
    expect(rd(`terms/${shardOf('たべる')}.json`)['たべる']).toContain(1358280);
    expect(rd(`terms/${shardOf('喰べる')}.json`)['喰べる']).toContain(1358280);
    expect(rd(`terms/${shardOf('ゆく')}.json`)['ゆく']).toContain(1578850);
    const got = rd(`entries/${entryChunkOf(1358280)}.json`)['1358280'];
    expect(got.definitionsJa.length).toBeGreaterThan(0);
    expect(got.pitch).toEqual([2]);
    expect(got.forms).toBeUndefined();
    expect(rd('meta.json').entryCount).toBe(5);
  });
});

describe('alternate readings of a kanji headword', () => {
  const word = (kana: object[], kanji: object[] = [{ common: true, text: '魚', tags: [] }]) => convertJmdict({
    tags: {}, words: [{ id: '1', kanji, kana, sense: [{ partOfSpeech: ['n'], misc: [], gloss: [{ text: 'fish' }] }] }],
  })[0];
  const kana = (text: string, appliesToKanji = ['*']) => ({ common: true, text, tags: [], appliesToKanji });

  it('keeps every other reading that applies to the headword', () => {
    expect(word([kana('さかな'), kana('うお')]).altReadings).toEqual([{ reading: 'うお', pitch: [] }]);
  });

  it('omits the field for one reading, a katakana twin, another spelling\'s reading, or a kana headword', () => {
    for (const e of [word([kana('さかな')]), word([kana('さかな'), kana('サカナ')]), word([kana('さかな'), kana('うお', ['肴'])]), word([kana('さかな'), kana('うお')], [])]) {
      expect(e).not.toHaveProperty('altReadings');
    }
  });

  it('gives each reading its own JPDB rank and pitch, never the main reading\'s', () => {
    const e = word([kana('さかな'), kana('うお'), kana('いお')]);
    enrichEntries([e], new Map([['魚\tさかな', [0]], ['魚\tうお', [2]]]), new Map());
    applyFreq([e], parseJpdbFreq([
      ['魚', 'freq', { reading: 'さかな', frequency: { value: 1885, displayValue: '1885' } }],
      ['魚', 'freq', { reading: 'うお', frequency: { value: 7000, displayValue: '7000' } }],
    ]));
    expect(e).toMatchObject({ freq: 1885, pitch: [0] });
    expect(e.altReadings).toEqual([{ reading: 'うお', pitch: [2], freq: 7000 }, { reading: 'いお', pitch: [] }]);
  });
});
