import { entryChunkOf, shardOf } from '../shared/dictFormat';
import type { DictEntry, LookupResult } from '../shared/types';
import { conditionFlagsForPos, conditionsMatch, deinflect, type Deinflection } from './deinflect';
import { collapseEmphaticSequences, elongationVariants, WAVE_DASH } from './emphasis';
import type { ShardLoader } from './shardLoader';

// A scan may only start on kana or a kanji-like character; punctuation, Latin, digits → no lookup.
const JAPANESE_START = /^[ぁ-ゖゝ-ゟァ-ヺヽ-ヿ々-〇〻ㇰ-ㇿ㐀-䶿一-鿿豈-﫿\u{20000}-\u{3134F}]/u;
// Characters that end a scan (whitespace and CJK/ASCII/fullwidth punctuation).
const SCAN_STOP = /[\s!-/:-@[-`{-~　-〄〈-〺〼-〿・！-／：-＠［-｀｛-･]/u;

/**
 * Halfwidth katakana → fullwidth, and separate (han)dakuten (ﾞ/ﾟ, or combining U+3099/U+309A as in
 * decomposed subtitle files) joined onto their kana, per code point,
 * remembering for each output character how many source code points it consumed so far.
 */
function normalise(scan: string): { chars: string[]; srcEnd: number[]; src: string[] } {
  const src = Array.from(scan);
  const chars: string[] = [];
  const srcEnd: number[] = [];
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (/[\u3099\u309A]/.test(src[i + 1] ?? '')) {
      const joined = (c + src[i + 1]).normalize('NFC');
      if (joined.length === 1) { chars.push(joined); srcEnd.push(i + 2); i++; continue; }
    }
    if (!isHalfwidthKana(c)) { chars.push(c); srcEnd.push(i + 1); continue; }
    const next = src[i + 1];
    if (next === 'ﾞ' || next === 'ﾟ') {
      const pair = (c + next).normalize('NFKC');
      if (pair.length === 1) { chars.push(pair); srcEnd.push(i + 2); i++; continue; }
    }
    chars.push(c.normalize('NFKC'));
    srcEnd.push(i + 1);
  }
  return { chars, srcEnd, src };
}

function isHalfwidthKana(c: string): boolean {
  const cp = c.codePointAt(0)!;
  return cp >= 0xff61 && cp <= 0xff9f;
}

function hiraganaToKatakana(s: string): string {
  return s.replace(/[ぁ-ゖ]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 0x60));
}

/** Katakana → hiragana (ァ-ヶ, ヽヾ); ー and everything else unchanged. */
export function katakanaToHiragana(s: string): string {
  return s.replace(/[ァ-ヶヽヾ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60));
}

/** `stretched`: respellings (emphatic text; a loanword written in hiragana, てきすと), tried only if `candidates` (the text as written) find nothing. */
interface Prefix { matchedText: string; candidates: Deinflection[]; stretched: Stretched[] }
interface Stretched extends Deinflection { interjectionOnly: boolean }

const isInterjection = (e: DictEntry): boolean => e.senses.some((s) => s.pos.some((p) => p.startsWith('interjection')));

const deinflectAll = (variants: string[]): Deinflection[] =>
  [...new Set(variants)].flatMap(deinflect).sort((a, b) => a.reasons.length - b.reasons.length);

function stretchedCandidates(text: string): Stretched[] {
  const hiragana = katakanaToHiragana(text);
  const collapsed = [collapseEmphaticSequences(text, false), collapseEmphaticSequences(text, true)].filter((t) => t !== text);
  const drawnOut = elongationVariants(hiragana);
  return [
    ...deinflectAll(collapsed.flatMap((t) => [t, katakanaToHiragana(t)])).map((d) => ({ ...d, interjectionOnly: false })),
    // A loanword in hiragana: never inflected, and one or two kana would match almost anything.
    ...(/^[ぁ-ゖー]{3,}$/.test(text) ? [{ term: hiraganaToKatakana(text), reasons: [], conditions: 0, interjectionOnly: false }] : []),
    // Dictionaries list many shouts in katakana only (キャー).
    ...[...new Set(drawnOut.flatMap((t) => [t, hiraganaToKatakana(t)]))].map((term) => ({ term, reasons: [], conditions: 0, interjectionOnly: true })),
  ];
}

/**
 * The entry as read in the text: if `term` is another of its readings, that reading with its own
 * frequency and pitch (うお → 魚【うお】, without さかな's rank).
 */
function asRead(entry: DictEntry, term: string): DictEntry {
  const kana = katakanaToHiragana(term);
  if (term === entry.headword || kana === katakanaToHiragana(entry.reading)) return entry;
  const alt = entry.altReadings?.find((r) => katakanaToHiragana(r.reading) === kana);
  return alt ? { ...entry, reading: alt.reading, pitch: alt.pitch, freq: alt.freq, kanaFreq: alt.kanaFreq, mainKanaFreq: entry.kanaFreq } : entry;
}

/**
 * Look up the longest dictionary words at the start of `scanText`.
 * Results are grouped by matchedText, longest first, like Yomitan (word boundaries in a line are
 * decided by segment.ts, not here); within a match, see rank (Yomitan order:
 * fewer deinflection reasons, exact headword match, JPDB frequency, common). Each entry appears at most once
 * for text as written (for the longest match it validly belongs to). Stretched spellings (すっっごーーい, うおお〜) match
 * only where the text as written doesn't; drawn-out vowels match interjections only. Returns [] if the scan does not start
 * with Japanese text or nothing matches.
 */
export async function lookup(scanText: string, loader: ShardLoader, maxLen = 20): Promise<LookupResult[]> {
  const { chars, srcEnd, src } = normalise(scanText);
  if (chars.length === 0 || !JAPANESE_START.test(chars[0])) return [];
  let len = Math.min(maxLen, chars.length);
  // 〜 ends a word, except that it may draw out an interjection (see `stretchedCandidates`).
  const stop = chars.findIndex((c) => SCAN_STOP.test(c) && !WAVE_DASH.test(c));
  if (stop !== -1) len = Math.min(len, stop);

  const prefixes: Prefix[] = [];
  for (let n = len; n > 0; n--) {
    const text = chars.slice(0, n).join('');
    const stretched = stretchedCandidates(text);
    prefixes.push({
      matchedText: src.slice(0, srcEnd[n - 1]).join(''),
      candidates: WAVE_DASH.test(text) ? [] : deinflectAll([text, katakanaToHiragana(text)]),
      stretched: WAVE_DASH.test(text) ? stretched.filter((c) => c.interjectionOnly) : stretched,
    });
  }

  const shards = new Map<number, Record<string, number[]>>();
  const chunks = new Map<number, Record<number, DictEntry>>();
  const idsFor = (term: string): number[] => shards.get(shardOf(term))?.[term] ?? [];
  const entryFor = (id: number): DictEntry | undefined => chunks.get(entryChunkOf(id))?.[id];
  /** Load the term shards for these candidates, then their entry chunks, each in parallel. */
  const load = async (cands: Deinflection[]): Promise<void> => {
    const terms = [...new Set(cands.map((c) => c.term))];
    const newShards = [...new Set(terms.map(shardOf))].filter((s) => !shards.has(s));
    await Promise.all(newShards.map(async (s) => shards.set(s, await loader.terms(s))));
    const newChunks = [...new Set(terms.flatMap((t) => idsFor(t).map(entryChunkOf)))].filter((c) => !chunks.has(c));
    await Promise.all(newChunks.map(async (c) => chunks.set(c, await loader.entries(c))));
  };

  const flagCache = new Map<number, number>();
  const posFlags = (e: DictEntry): number => {
    let f = flagCache.get(e.id);
    if (f === undefined) flagCache.set(e.id, (f = conditionFlagsForPos(e.senses.flatMap((s) => s.pos))));
    return f;
  };

  const matches = (cand: Deinflection): DictEntry[] => idsFor(cand.term).map(entryFor)
    .filter((e): e is DictEntry => !!e && conditionsMatch(cand.conditions, posFlags(e)));

  await load(prefixes.flatMap((p) => p.candidates));
  const unmatched = new Set(prefixes.filter((p) => !p.candidates.some((c) => matches(c).length)));
  await load([...unmatched].flatMap((p) => p.stretched));

  const seen = new Set<number>();
  const results: LookupResult[] = [];
  for (const p of prefixes) {
    const groups = new Map<string, LookupResult>();
    const add = (cand: Deinflection, entries: DictEntry[], shown: Set<number>, extra?: Partial<LookupResult>): void => {
      for (const entry of entries) {
        if (shown.has(entry.id)) continue;
        shown.add(entry.id);
        const key = `${cand.term}\u0000${cand.reasons.join('\u0000')}`;
        let group = groups.get(key);
        if (!group) groups.set(key, (group = { matchedText: p.matchedText, dictionaryForm: cand.term, reasons: cand.reasons, entries: [], ...extra }));
        group.entries.push(asRead(entry, cand.term));
      }
    };
    if (unmatched.has(p)) {
      // Respellings are guesses, so they don't count as `seen`: a shorter match as written (まあ in
      // まああなた) must stay available to the segmenter. The popup shows each entry once.
      const here = new Set<number>();
      for (const c of p.stretched) {
        add(c, matches(c).filter((e) => !c.interjectionOnly || isInterjection(e)), here, { respelled: c.interjectionOnly ? 'drawn-out' : 'other' });
      }
    } else for (const c of p.candidates) add(c, matches(c), seen);
    results.push(...rank(groups));
  }
  return results;
}

/**
 * Within one matchedText and tier, mirror Yomitan's _sortTermDictionaryEntries: fewer deinflection
 * reasons, then exact match (deinflected text === headword), then JPDB frequency rank (lower first,
 * unknown last), then `common`. Entries inside a group use the same order (reasons are shared).
 */
function rank(groups: Map<string, LookupResult>): LookupResult[] {
  const sorted = [...groups.values()];
  for (const g of sorted) g.entries.sort((a, b) => compareEntries(g, a, g, b));
  sorted.sort((a, b) => a.reasons.length - b.reasons.length || compareEntries(a, a.entries[0], b, b.entries[0]));
  return sorted;
}

const freqOf = (e: DictEntry): number => e.freq ?? Infinity;

function compareEntries(ga: LookupResult, a: DictEntry, gb: LookupResult, b: DictEntry): number {
  const exact = Number(gb.dictionaryForm === b.headword) - Number(ga.dictionaryForm === a.headword);
  if (exact) return exact;
  const fa = freqOf(a), fb = freqOf(b);
  if (fa !== fb) return fa < fb ? -1 : 1;
  return Number(b.common) - Number(a.common);
}
