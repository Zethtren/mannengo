import { describe, it, expect } from 'vitest';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
// @ts-expect-error plain .mjs build script
import { convertNames, writeNames } from '../../scripts/dict/jmnedict.mjs';
import { contextReading } from '../../src/dictionary/contextReading';
import { segment } from '../../src/dictionary/segment';
import { nameShardOf } from '../../src/shared/dictFormat';
import type { DictEntry, LookupResult } from '../../src/shared/types';

const nm = (kanji: string, kana: string, ...type: string[]) => ({ kanji: [{ text: kanji }], kana: [{ text: kana, appliesToKanji: ['*'] }], translation: [{ type }] });
const names: Map<string, [string, number]> = convertNames({ words: [
  nm('斉藤', 'さいと', 'place'), nm('斉藤', 'まえだ', 'surname'), nm('斉藤', 'さいとう', 'surname'), nm('斉藤由貴', 'さいとうゆき', 'person'),
  nm('由貴', 'よしたか', 'masc'), nm('由貴', 'ゆき', 'fem'), nm('八神', 'やかみ', 'surname'), nm('八神', 'やがみ', 'place', 'surname'),
  nm('善逸', 'よしいつ', 'unclass'), nm('いつ絵', 'いつえ', 'fem'), nm('月', 'つき', 'fem'),
] });

describe('usual reading of a name', () => {
  it('is the one real people have, then the one with more kinds of use', () => {
    expect([names.get('斉藤'), names.get('由貴'), names.get('八神')]).toEqual([['さいとう', 1], ['ゆき', 1], ['やがみ', 0]]);
  });
  it('skips unclassified names, names with kana and single kanji', () => {
    expect(['善逸', 'いつ絵', '月'].map((n) => names.has(n))).toEqual([false, false, false]);
  });
  it('is written where the app looks for it', () => {
    const dir = mkdtempSync(join(tmpdir(), 'names-')); writeNames(names, dir);
    expect(JSON.parse(readFileSync(join(dir, `names/${nameShardOf('斉藤')}.json`), 'utf8'))['斉藤']).toEqual(['さいとう', 1]);
  });
});

describe('names in a line', () => {
  const entry = (headword: string, reading: string, freq: number): DictEntry => ({ id: headword.charCodeAt(0), headword, reading, senses: [], definitionsJa: [], pitch: [], common: true, freq });
  const WORDS = [entry('大', 'だい', 900), entry('山', 'やま', 700), entry('大人', 'おとな', 800), entry('が', 'が', 2)];
  const lookup = async (t: string): Promise<LookupResult[]> => WORDS.filter((e) => t.startsWith(e.headword)).map((e) => ({ matchedText: e.headword, dictionaryForm: e.headword, reasons: [], entries: [e] }));
  const source = async () => ({ 大山: ['おおやま', 60], 大人: ['おおひと', 0] }) as Record<string, [string, number]>;
  it('read as a name, and marked so its characters can still be looked up', async () => {
    expect((await segment('大山が', lookup, source))[0]).toEqual({ start: 0, end: 2, word: true, name: true, ruby: [{ start: 0, end: 2, reading: 'おおやま' }] });
  });
  it('do not displace ordinary words', async () => { expect((await segment('大人が', lookup, source))[0].ruby![0].reading).toBe('おとな'); });
});

describe('contextReading', () => {
  it.each<[string, string, string, string | undefined]>([
    ['９', '時', 'から', 'じ'], ['１２', '時に', '', 'じに'], ['30', '人', 'の', 'にん'], ['１', '人', 'で', 'り'], ['8月１２', '日', '', 'にち'], ['8月1', '日', '', 'たち'], ['5', '日', '', 'か'],
    ['５', '分', 'だ', 'ふん'], ['10', '分', '', 'ぷん'], ['4', '分', 'の1', 'ぶん'], ['3', '本', '', 'ぼん'], ['二十', '名', '', 'めい'],
    ['', '何', '本', 'なん'], ['三日', '間', '', 'かん'], ['この', '間', '', undefined], ['山本', '君', 'も', 'くん'], ['', '君', 'も', undefined],
    ['', '何', 'なの', 'なん'], ['', '何', 'を', undefined], ['横断', '中', '', 'ちゅう'], ['箱の', '中', '', undefined], ['食事', '後', '', 'ご'], ['その', '後', '', undefined], ['その', '時', '', undefined],
  ])('%s[%s]%s → %s', (before, surface, after, out) => { expect(contextReading(surface, before, after)).toBe(out); });
});
