// Yomitan's tests for taking Japanese text apart, replicated against our ports and our own lookup, plus
// extensions that run the same tables end to end. Not replicated (no such feature here): romaji/IME input,
// full-width digits and Latin, ㌀-style compatibility characters, text replacements, primary reading, MeCab.
import { describe, it, expect } from 'vitest';
import type { DictEntry } from '../../src/shared/types';
import { shardOf, entryChunkOf } from '../../src/shared/dictFormat';
import { CONDITION_FLAGS, conditionsMatch, deinflect } from '../../src/dictionary/deinflect';
import { japaneseTransforms } from '../../src/dictionary/japaneseTransforms';
import { collapseEmphaticSequences } from '../../src/dictionary/emphasis';
import { katakanaToHiragana, lookup } from '../../src/dictionary/lookup';
import { segment } from '../../src/dictionary/segment';
import type { ShardLoader } from '../../src/dictionary/shardLoader';
import { distributeFurigana } from '../../src/content/furigana';
import { transformTests, type TransformCase } from '../fixtures/yomitan/transforms';
import * as util from '../fixtures/yomitan/japaneseUtil';

const entry = (id: number, headword: string, reading: string, pos: string[], freq?: number): DictEntry =>
  ({ id, headword, reading, senses: [{ pos, glosses: ['x'], misc: [] }], definitionsJa: [], pitch: [], common: false, ...(freq ? { freq, kanaFreq: freq } : {}) });

function loaderOf(entries: DictEntry[]): ShardLoader {
  const terms = new Map<number, Record<string, number[]>>();
  const chunks = new Map<number, Record<number, DictEntry>>();
  for (const e of entries) {
    for (const t of new Set([e.headword, e.reading])) {
      const rec = terms.get(shardOf(t)) ?? {};
      (rec[t] ??= []).push(e.id);
      terms.set(shardOf(t), rec);
    }
    const c = entryChunkOf(e.id);
    chunks.set(c, { ...(chunks.get(c) ?? {}), [e.id]: e });
  }
  return { async terms(s) { return terms.get(s) ?? {}; }, async entries(c) { return chunks.get(c) ?? {}; } };
}

/** Yomitan's hasTermReasons. */
const hasTerm = ({ source, term, rule, reasons }: TransformCase): boolean => deinflect(source).some((d) =>
  d.term === term
  && (rule === null || conditionsMatch(d.conditions, CONDITION_FLAGS.get(rule)!))
  && (reasons === null || (d.reasons.length === reasons.length && d.reasons.every((r, i) => r === reasons[i]))));

describe('Yomitan: Japanese deinflection', () => {
  it('has the whole table and knows every rule name in it', () => {
    const all = transformTests.flatMap((c) => c.tests);
    expect(all.length).toBe(1446);
    expect(all.filter((c) => c.rule !== null && !CONDITION_FLAGS.has(c.rule))).toEqual([]);
  });
  describe.each(transformTests)('$category (valid: $valid)', ({ valid, tests }) => {
    it.each(tests)('$source / $term $reasons', (c) => { expect(hasTerm(c)).toBe(valid); });
  });
});

describe('Yomitan: deinflection rules never cycle', () => {
  it('from every inflected suffix', () => {
    const rules = Object.values(japaneseTransforms.transforms).flatMap((t) => t.rules).filter((r) => r.type === 'suffix')
      .map((r) => ({ ...r, suffix: r.isInflected.source.slice(0, -1), in: r.conditionsIn.reduce((f, c) => f | CONDITION_FLAGS.get(c)!, 0), out: r.conditionsOut.reduce((f, c) => f | CONDITION_FLAGS.get(c)!, 0) }));
    interface Node { text: string; flags: number; rule: number; prev: Node | null }
    const nodes: Node[] = rules.map((r) => ({ text: `?${r.suffix}`, flags: 0, rule: -1, prev: null }));
    const cycles: string[] = [];
    for (const node of nodes) { // grows while iterating
      rules.forEach((r, i) => {
        if (!conditionsMatch(node.flags, r.in) || !node.text.endsWith(r.suffix)) return;
        const next: Node = { text: r.deinflect(node.text), flags: r.out, rule: i, prev: node };
        if (!next.text) return;
        for (let n: Node | null = node; n; n = n.prev) {
          if (n.rule === i && n.text === next.text && n.flags === next.flags) { cycles.push(`${node.text} → ${next.text}`); return; }
        }
        nodes.push(next);
      });
    }
    expect(cycles).toEqual([]);
  }, 30_000);
});

describe('Yomitan: Japanese text utilities', () => {
  it.each(util.emphatic)('collapseEmphaticSequences %o → %s', ([text, full], out) => { expect(collapseEmphaticSequences(text, full)).toBe(out); });
  it.each(util.furigana)('distributeFurigana %o', ([term, reading], out) => { expect(distributeFurigana(term, reading)).toEqual(out); });
  // We always keep ー, so only those rows of the table apply.
  it.each(util.katakanaToHiragana.filter(([s, , keep]) => keep || !s.includes('ー')))('katakanaToHiragana %s → %s', (s, out) => { expect(katakanaToHiragana(s)).toBe(out); });
});

describe('Yomitan: half-width and decomposed kana, through lookup', () => {
  const kanaOnly = (rows: [string, string][]) => rows.filter(([, out]) => /^[ぁ-ゖァ-ヺ][ぁ-ヺ]*$/.test(out)); // not a stray leading mark
  it.each(kanaOnly([...util.halfWidth, ...util.combiningDakuten, ...util.combiningHandakuten, ...util.combiningMisc]))('%s is looked up as %s', async (text, word) => {
    const [r] = await lookup(text, loaderOf([entry(1, word, word, ['n'])]));
    expect([r?.matchedText, r?.entries[0].headword]).toEqual([text, word]);
  });
  // Yomitan skips ワヰヱヲ + ゛, but Unicode does have ヷヸヹヺ, so we compose them.
  const composes = ([t]: [string, string]) => t.normalize('NFC').length === 1;
  it('ワヰヱヲ + ゛ are the only ignored pairs with a composed form', () => {
    expect(util.combiningIgnored.filter(composes).map(([t]) => t.normalize('NFC'))).toEqual(['ヷ', 'ヸ', 'ヹ', 'ヺ']);
  });
  it.each(util.combiningIgnored.filter((r) => !composes(r)))('%s has no composed form and is left as it is', async (text, same) => {
    expect((await lookup(text, loaderOf([entry(1, same, same, ['n'])])))[0].matchedText).toBe(text);
  });
});

// Terms from Yomitan's test/data/dictionaries/valid-dictionary1.
const V5 = "Godan verb with 'u' ending", INT = 'interjection (kandoushi)', ADJ = 'adjective (keiyoushi)';
const YOMITAN_DICT = loaderOf([
  entry(1, '打', 'だ', ['n']), entry(2, '打', 'ダース', ['n']), entry(3, '打つ', 'うつ', [V5]), entry(4, '打つ', 'ぶつ', [V5]),
  entry(5, '打ち込む', 'うちこむ', [V5]), entry(6, '打ち込む', 'ぶちこむ', [V5]), entry(7, '画像', 'がぞう', ['n']),
  entry(8, 'テキスト', 'テキスト', ['n']), entry(9, 'お手前', 'おてまえ', ['n']), entry(10, '土木工事', 'どぼくこうじ', ['n']),
  entry(11, 'のたまう', 'のたまう', [V5]), entry(12, '凄い', 'すごい', [ADJ]),
]);
const WHOLE = ['-て', '-いる', '-ます', 'negative', '-た'];
describe('Yomitan: translator results (term, reading, matched text, reasons)', () => {
  it.each<[string, [string, string, string, string[]][]]>([
    ['打', [['打', 'だ', '打', []], ['打', 'ダース', '打', []]]],
    ['打つ', [['打つ', 'うつ', '打つ', []], ['打つ', 'ぶつ', '打つ', []], ['打', 'だ', '打', []], ['打', 'ダース', '打', []]]],
    ['打ち込む', [['打ち込む', 'うちこむ', '打ち込む', []], ['打ち込む', 'ぶちこむ', '打ち込む', []], ['打つ', 'うつ', '打ち', ['continuative']], ['打つ', 'ぶつ', '打ち', ['continuative']], ['打', 'だ', '打', []], ['打', 'ダース', '打', []]]],
    ['画像', [['画像', 'がぞう', '画像', []]]],
    ['だ', [['打', 'だ', 'だ', []]]],
    ['ダース', [['打', 'ダース', 'ダース', []], ['打', 'だ', 'ダ', []]]],
    ['うつ', [['打つ', 'うつ', 'うつ', []]]],
    ['ぶつ', [['打つ', 'ぶつ', 'ぶつ', []]]],
    ['うちこむ', [['打ち込む', 'うちこむ', 'うちこむ', []], ['打つ', 'うつ', 'うち', ['continuative']]]],
    ['ぶちこむ', [['打ち込む', 'ぶちこむ', 'ぶちこむ', []], ['打つ', 'ぶつ', 'ぶち', ['continuative']]]],
    ['がぞう', [['画像', 'がぞう', 'がぞう', []]]],
    ['為る', []],
    ['する', []],
    ['打ち込んでいませんでした', [['打ち込む', 'うちこむ', '打ち込んでいませんでした', WHOLE], ['打ち込む', 'ぶちこむ', '打ち込んでいませんでした', WHOLE], ['打つ', 'うつ', '打ち', ['continuative']], ['打つ', 'ぶつ', '打ち', ['continuative']], ['打', 'だ', '打', []], ['打', 'ダース', '打', []]]],
    ['お手前', [['お手前', 'おてまえ', 'お手前', []]]],
    ['土木工事', [['土木工事', 'どぼくこうじ', '土木工事', []]]],
    ['のたもうた', [['のたまう', 'のたまう', 'のたもうた', ['-た']]]],
    ['ウツ', [['打つ', 'うつ', 'ウツ', []]]],
    ['てきすと', [['テキスト', 'テキスト', 'てきすと', []]]],
    ['ｳﾂ', [['打つ', 'うつ', 'ｳﾂ', []]]],
    ['すっっごーーい', [['凄い', 'すごい', 'すっっごーーい', []]]],
  ])('%s', async (text, expected) => {
    const got = (await lookup(text, YOMITAN_DICT)).flatMap((r) => r.entries.map((e) => [e.headword, e.reading, r.matchedText, r.reasons]));
    expect(got).toEqual(expected);
  });
});

describe('extended: every Yomitan inflection, looked up inside a sentence', () => {
  const POS: Record<string, string[]> = { v1: ['v1'], v1d: ['v1'], v1p: ['v1'], v5: [V5], v5d: [V5], v5s: ["Godan verb with 'su' ending"], vk: ['vk'], vs: ['vs-i'], vz: ['vz'], 'adj-i': [ADJ] };
  const anyPos = Object.values(POS).flat();
  const cases = transformTests.filter((c) => c.valid).flatMap((c) => c.tests);
  it.each(cases)('$source… → $term', async ({ source, term, rule }) => {
    const e = entry(1, term, term, rule === null ? anyPos : POS[rule] ?? anyPos);
    const [r] = await lookup(`${source}。`, loaderOf([e]));
    expect([r?.matchedText, r?.entries[0].headword]).toEqual([source, term]);
  });
});

describe('extended: splitting lines into words', () => {
  const dict = loaderOf([
    entry(1, '思い出す', 'おもいだす', ["Godan verb with 'su' ending"], 900), entry(2, '成る', 'なる', ["Godan verb with 'ru' ending"], 16),
    entry(3, '思い', 'おもい', ['n'], 700), entry(4, '凄い', 'すごい', [ADJ], 90), entry(5, '打ち込む', 'うちこむ', [V5], 6000),
    entry(6, 'が', 'が', ['particle'], 7), entry(7, 'テキスト', 'テキスト', ['n'], 5000), entry(8, 'を', 'を', ['particle'], 6),
    entry(9, '食べる', 'たべる', ['Ichidan verb'], 300), entry(10, 'うわー', 'うわー', [INT]), entry(11, '餓鬼', 'がき', ['n'], 3000),
  ]);
  it.each([
    ['思い出せなくなった', ['思い出せなく', 'なった']], // Yomitan's MeCab parse test, with our own segmenter
    ['すっっごーーくなった', ['すっっごーーく', 'なった']],
    ['すっごーいが', ['すっごーい', 'が']],
    ['うわああ〜、凄い', ['うわああ〜', '、', '凄い']],
    ['か\u3099きが食べた', ['か\u3099き', 'が', '食べた']],
    ['ﾃｷｽﾄを打ち込んでいませんでした', ['ﾃｷｽﾄ', 'を', '打ち込んでいませんでした']],
  ])('%s', async (text, words) => {
    expect((await segment(text, (t) => lookup(t, dict))).map((s) => text.slice(s.start, s.end))).toEqual(words);
  });
});

describe('extended: properties of the ports', () => {
  it.each(util.emphatic.map(([[t]]) => t))('collapsing %s twice changes nothing more', (t) => {
    for (const full of [false, true]) { const once = collapseEmphaticSequences(t, full); expect(collapseEmphaticSequences(once, full)).toBe(once); }
  });
  it.each(util.furigana.map(([i]) => i))('furigana for %s（%s） loses no text and no reading', (term, reading) => {
    const segs = distributeFurigana(term, reading);
    expect(segs.map((s) => s.text).join('')).toBe(term);
    if (reading) expect(segs.map((s) => s.reading || s.text).join('')).toBe(reading);
  });
  it('splits readings Yomitan has no case for', () => {
    const f = (t: string, r: string) => distributeFurigana(t, r).map((s) => (s.reading ? `${s.text}(${s.reading})` : s.text)).join(' ');
    expect(f('魚', 'うお')).toBe('魚(うお)');
    expect(f('打ち込む', 'ぶちこむ')).toBe('打(ぶ) ち 込(こ) む');
    expect(f('食べ過ぎる', 'たべすぎる')).toBe('食(た) べ 過(す) ぎる');
    expect(f('お母さん', 'おかあさん')).toBe('お 母(かあ) さん');
  });
});
