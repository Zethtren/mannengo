import { distributeFuriganaInflected, isKana } from '../content/furigana';
import { nameShardOf } from '../shared/dictFormat';
import type { DictEntry, LookupResult, Ruby, Segment } from '../shared/types';
import { contextReading } from './contextReading';
import { WAVE_DASH } from './emphasis';
import type { Names } from './shardLoader';

export type { Segment };

// Word segmentation for subtitle lines.
//
// Yomitan's own sentence parser is greedy (longest dictionary match from the left), which goes
// wrong in kana: の|こと becomes のこ (鋸, a reading), に|なった becomes 担った. Like MeCab-style
// tokenizers, we instead pick the split of the whole line with the lowest total cost, where a
// word's cost comes from its JPDB frequency rank. For kana text matching a kanji word we use how
// often that word is *written in kana* (どろぼう for 泥棒 is plausible; のこ for 鋸 is not).

const UNKNOWN_RANK = 1_000_000;
/** Per-word cost: prefers fewer, longer words when frequencies are comparable. */
const WORD_COST = 1.5;
/** Per deinflection step: an inflected reading is slightly less likely than a plain word. */
const REASON_COST = 0.3;
/** A match that needed respelling (サッカーや as サカヤ) must clearly beat the text as written. */
const RESPELLED_COST = { 'drawn-out': 3, other: 5 };
/**
 * 〜, or ー after hiragana, that is left over just draws out the word before it (そうですね〜, だめー), so
 * it's cheap and never pulls the end off that word. With more kana after it, it is as likely to be
 * part of a word (やーい) as not (ありがとーございます), so it costs more there.
 */
const LEFTOVER_MARK_COST = { wave: 0, bar: 2, midLine: 8 };
/** JPDB ranks mostly main readings; assume an unranked other reading is this many times rarer. */
const UNRANKED_READING_FACTOR = 10;
/** A character no dictionary word covers. */
const UNKNOWN_CHAR_COST = Math.log(UNKNOWN_RANK) + WORD_COST + 3;

/** Rank a name is assumed to have: 300,000 if no known person has it, down to 3,000 for the most common. */
const nameRank = (people: number): number => Math.max(3_000, 300_000 / (1 + people));
const NAME_RUN = /^[㐀-䶿一-鿿豈-﫿々][㐀-䶿一-鿿豈-﫿々ヶケノ]{1,9}/;

const KANA_ONLY = /^[ぁ-ゖゝゞァ-ヺー-ヾ]+$/;
const HAS_NON_KANA = /[^ぁ-ゖゝゞァ-ヺー-ヾ]/;
const USUALLY_KANA = 'word usually written using kana alone';
const USUALLY_KANA_HANDICAP = 20;

function rank(e: DictEntry, kanaText: boolean): number {
  if (kanaText && HAS_NON_KANA.test(e.headword)) {
    const estimate = e.mainKanaFreq === undefined ? undefined : e.mainKanaFreq * UNRANKED_READING_FACTOR;
    return e.kanaFreq ?? (usuallyKana(e) ? e.freq : undefined) ?? estimate ?? UNKNOWN_RANK;
  }
  return e.freq ?? UNKNOWN_RANK;
}

const usuallyKana = (e: DictEntry): boolean => e.senses?.[0]?.misc?.includes(USUALLY_KANA) ?? false;

/**
 * How a word written with kanji is most likely read. The rank of a word normally written in kana
 * (あれ, こと) overstates how often its kanji (彼, 事) is read that way, so it is handicapped: enough
 * for 彼 to be かれ, not so much that 事 becomes the rare じ.
 */
function likeliestReading(groups: LookupResult[]): { term: string; reading: string } | undefined {
  const score = (g: LookupResult, e: DictEntry): number[] => [Number(e.headword !== g.dictionaryForm), g.reasons.length, rank(e, false) * (usuallyKana(e) ? USUALLY_KANA_HANDICAP : 1)];
  return groups.flatMap((g) => g.entries.map((e) => ({ term: g.dictionaryForm, reading: e.reading, by: score(g, e) })))
    .sort((x, y) => x.by[0] - y.by[0] || x.by[1] - y.by[1] || x.by[2] - y.by[2])[0];
}

/** 来る is the one verb whose kanji changes reading: 来た き, 来ない こ, 来れば く. */
function kuruStem(surface: string): string {
  const after = surface.slice(surface.lastIndexOf('来') + 1);
  if (/^(る|れば)/.test(after)) return 'く';
  return /^(な(?![さが])|[らいよさずぬれ])/.test(after) ? 'こ' : 'き';
}

/** Readings over the kanji of `surface`, a form of `term`; positions start at `offset`. */
export function surfaceRuby(surface: string, term: string, reading: string, offset: number): Ruby[] {
  if (term.endsWith('来る') && reading.endsWith('くる')) reading = `${reading.slice(0, -2)}${kuruStem(surface)}る`;
  const out: Ruby[] = [];
  let at = offset;
  for (const s of distributeFuriganaInflected(term, reading, surface)) {
    if (s.reading && ![...s.text].every(isKana)) out.push({ start: at, end: at + s.text.length, reading: s.reading });
    const sugi = s.reading ? -1 : s.text.indexOf('過ぎ'); // the added verb in 小さ過ぎる
    if (sugi >= 0) out.push({ start: at + sugi, end: at + sugi + 1, reading: 'す' });
    at += s.text.length;
  }
  return out;
}

/** Cost of reading `g.matchedText` as one word: its most plausible entry. */
export function wordCost(g: LookupResult): number {
  const kanaText = KANA_ONLY.test(g.matchedText);
  let best = Infinity;
  for (const e of g.entries) {
    // 彼の as a rare spelling of あの must not borrow its frequency.
    const rareSpelling = !kanaText && usuallyKana(e) && e.headword !== g.dictionaryForm;
    best = Math.min(best, Math.log(Math.max(1, rank(e, kanaText) * (rareSpelling ? USUALLY_KANA_HANDICAP : 1))));
  }
  return best + WORD_COST + REASON_COST * g.reasons.length + (g.respelled ? RESPELLED_COST[g.respelled] : 0);
}

type NameSource = (shard: number) => Promise<Names>;

async function segmentLine(line: string, offset: number, lookup: (text: string) => Promise<LookupResult[]>, names?: NameSource): Promise<Segment[]> {
  const n = line.length;
  const best = new Array<number>(n + 1).fill(Infinity);
  const back = new Array<{ from: number; word: boolean; as?: LookupResult[]; name?: string }>(n + 1);
  best[0] = 0;
  for (let i = 0; i < n; i++) {
    if (best[i] === Infinity) continue;
    const relax = (len: number, cost: number, as?: LookupResult[], name?: string) => {
      const j = i + len;
      if (j <= n && best[i] + cost < best[j]) { best[j] = best[i] + cost; back[j] = { from: i, word: !!as || !!name, as, name }; }
    };
    const wave = WAVE_DASH.test(line[i]);
    const leftover = !wave && !/[ぁ-ゖ]ー+$/.test(line.slice(0, i + 1)) ? UNKNOWN_CHAR_COST
      : /^[ー〜～]*[ぁ-ヺ]/.test(line.slice(i)) ? LEFTOVER_MARK_COST.midLine : LEFTOVER_MARK_COST[wave ? 'wave' : 'bar'];
    relax(line.codePointAt(i)! > 0xffff ? 2 : 1, leftover);
    const found = await lookup(line.slice(i));
    for (const g of found) {
      relax(g.matchedText.length, wordCost(g), found);
    }
    const run = names && line.slice(i).match(NAME_RUN)?.[0];
    if (run) {
      const known = await names(nameShardOf(run));
      for (let len = 2; len <= run.length; len++) {
        const hit = known[run.slice(0, len)];
        if (hit) relax(len, Math.log(nameRank(hit[1])) + WORD_COST, found, hit[0]);
      }
    }
  }
  const out: Segment[] = [];
  for (let j = n; j > 0; j = back[j].from) {
    const { from, word, as, name } = back[j];
    const surface = line.slice(from, j);
    const here = KANA_ONLY.test(surface) ? [] : as?.filter((g) => g.matchedText === surface) ?? [];
    const inContext = here.length ? contextReading(surface, line.slice(0, from), line.slice(j)) : undefined;
    const known = name ?? inContext;
    const read = known ? { term: surface, reading: known } : likeliestReading(here);
    const ruby = read?.reading ? surfaceRuby(surface, read.term, read.reading, offset + from) : [];
    out.push({ start: offset + from, end: offset + j, word, ...(ruby.length ? { ruby } : {}), ...(name && !here.length ? { name: true as const } : {}) });
  }
  return out.reverse();
}

/**
 * Split text into words (UTF-16 offsets). Newlines and characters no word covers become
 * non-word segments. Hovering any character of a word then looks up the whole word.
 */
export async function segment(text: string, lookup: (text: string) => Promise<LookupResult[]>, names?: NameSource): Promise<Segment[]> {
  const out: Segment[] = [];
  let pos = 0;
  for (const line of text.split('\n')) {
    out.push(...(await segmentLine(line, pos, lookup, names)));
    pos += line.length;
    if (pos < text.length) { out.push({ start: pos, end: pos + 1, word: false }); pos++; }
  }
  return out;
}
