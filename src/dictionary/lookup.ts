import { entryChunkOf, shardOf } from '../shared/dictFormat';
import type { DictEntry, LookupResult } from '../shared/types';
import { conditionFlagsForPos, conditionsMatch, deinflect, type Deinflection } from './deinflect';
import type { ShardLoader } from './shardLoader';

// A scan may only start on kana or a kanji-like character; punctuation, Latin, digits → no lookup.
const JAPANESE_START = /^[ぁ-ゖゝ-ゟァ-ヺヽ-ヿ々-〇〻ㇰ-ㇿ㐀-䶿一-鿿豈-﫿\u{20000}-\u{3134F}]/u;
// Characters that end a scan (whitespace and CJK/ASCII/fullwidth punctuation).
const SCAN_STOP = /[\s!-/:-@[-`{-~　-〄〈-〺〼-〿・！-／：-＠［-｀｛-･]/u;

/**
 * Halfwidth katakana → fullwidth (combining ﾞ/ﾟ into one character), per code point,
 * remembering for each output character how many source code points it consumed so far.
 */
function normalise(scan: string): { chars: string[]; srcEnd: number[]; src: string[] } {
  const src = Array.from(scan);
  const chars: string[] = [];
  const srcEnd: number[] = [];
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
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

/** Katakana → hiragana (ァ-ヶ, ヽヾ); ー and everything else unchanged. */
export function katakanaToHiragana(s: string): string {
  return s.replace(/[ァ-ヶヽヾ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60));
}

interface Prefix { matchedText: string; kanaOnly: boolean; candidates: Deinflection[] }

const KANA_ONLY = /^[ぁ-ゖゝゞァ-ヺー-ヾ]+$/;
const HAS_NON_KANA = /[^ぁ-ゖゝゞァ-ヺー-ヾ]/;
const USUALLY_KANA = 'word usually written using kana alone';

/**
 * Kana text that only matched a kanji word through its reading (の→鋸 のこ, に→担う になう,
 * は→羽). Such hits are rarely what the text means, so like 10ten/Yomitan-with-frequency they
 * rank after every "real" match: otherwise a particle swallows the text that follows it.
 * Common words whose main sense is usually written in kana (成る, 有難う, 一寸) are genuinely
 * written that way, so they are not weak. Rare "usually kana" words (鋸 のこ, 咎 とが) and words
 * where only a minor sense is kana (行く) still are.
 */
function isReadingOnlyMatch(kanaOnly: boolean, e: DictEntry): boolean {
  if (!kanaOnly || !HAS_NON_KANA.test(e.headword)) return false;
  return !(e.common && (e.senses[0]?.misc.includes(USUALLY_KANA) ?? false));
}

/**
 * Look up the longest dictionary words at the start of `scanText`.
 * Results are grouped by matchedText, longest first (kana reading-only matches of kanji words
 * after all others, see isReadingOnlyMatch); within a match and tier, see rank (Yomitan order:
 * fewer deinflection reasons, exact headword match, JPDB frequency, common). Each entry appears at most once
 * (for the longest match it validly belongs to). Returns [] if the scan does not start
 * with Japanese text or nothing matches.
 */
export async function lookup(scanText: string, loader: ShardLoader, maxLen = 20): Promise<LookupResult[]> {
  const { chars, srcEnd, src } = normalise(scanText);
  if (chars.length === 0 || !JAPANESE_START.test(chars[0])) return [];
  let len = Math.min(maxLen, chars.length);
  const stop = chars.findIndex((c) => SCAN_STOP.test(c));
  if (stop !== -1) len = Math.min(len, stop);

  const prefixes: Prefix[] = [];
  for (let n = len; n > 0; n--) {
    const text = chars.slice(0, n).join('');
    const variants = [...new Set([text, katakanaToHiragana(text)])];
    const candidates = variants.flatMap(deinflect).sort((a, b) => a.reasons.length - b.reasons.length);
    prefixes.push({ matchedText: src.slice(0, srcEnd[n - 1]).join(''), kanaOnly: KANA_ONLY.test(text), candidates });
  }

  // Load all needed term shards, then all needed entry chunks, in parallel.
  const termSet = new Set(prefixes.flatMap((p) => p.candidates.map((c) => c.term)));
  const shardIds = [...new Set([...termSet].map(shardOf))];
  const shards = new Map(await Promise.all(shardIds.map(async (s) => [s, await loader.terms(s)] as const)));
  const idsFor = (term: string): number[] => shards.get(shardOf(term))?.[term] ?? [];
  const chunkIds = [...new Set([...termSet].flatMap((t) => idsFor(t).map(entryChunkOf)))];
  const chunks = new Map(await Promise.all(chunkIds.map(async (c) => [c, await loader.entries(c)] as const)));
  const entryFor = (id: number): DictEntry | undefined => chunks.get(entryChunkOf(id))?.[id];

  const flagCache = new Map<number, number>();
  const posFlags = (e: DictEntry): number => {
    let f = flagCache.get(e.id);
    if (f === undefined) flagCache.set(e.id, (f = conditionFlagsForPos(e.senses.flatMap((s) => s.pos))));
    return f;
  };

  const seen = new Set<number>();
  const results: LookupResult[] = [];
  const weakResults: LookupResult[] = [];
  for (const { matchedText, kanaOnly, candidates } of prefixes) {
    const groups = new Map<string, LookupResult>();
    const weakGroups = new Map<string, LookupResult>();
    for (const cand of candidates) {
      for (const id of idsFor(cand.term)) {
        if (seen.has(id)) continue;
        const entry = entryFor(id);
        if (!entry || !conditionsMatch(cand.conditions, posFlags(entry))) continue;
        seen.add(id);
        const key = `${cand.term}\u0000${cand.reasons.join('\u0000')}`;
        const into = isReadingOnlyMatch(kanaOnly, entry) ? weakGroups : groups;
        let group = into.get(key);
        if (!group) into.set(key, (group = { matchedText, dictionaryForm: cand.term, reasons: cand.reasons, entries: [] }));
        group.entries.push(entry);
      }
    }
    results.push(...rank(groups));
    weakResults.push(...rank(weakGroups));
  }
  return [...results, ...weakResults];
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
