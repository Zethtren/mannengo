import type { MediaInfo } from '../shared/types';

// Group 1 = text before the number, group 2 = the episode number, group 3 = an optional "v2" revision.
const EPISODE_PATTERNS: RegExp[] = [
  /(S\d{1,2}\s?E)(\d{1,3})(?!\d)()/i,
  /(第\s*)(\d{1,3})()(?=\s*[話话回])/,
  /(\bEP?\.?\s?)(\d{1,3})(?!\d|p\b)()/i,
  /(\s-\s)(\d{1,3})(v\d)?(?=\s|\[|\(|$)/,
  /(\[)(\d{1,3})(v\d)?(?=\])/,
  /(_)(\d{1,3})()$/,
];

/** Where the episode number sits in a filename (`start`/`end` span the digits plus any "v2"). */
export function episodeSpan(name: string): { episode: number; start: number; end: number } | null {
  const base = name.replace(/\.[A-Za-z0-9]{2,4}$/, '');
  for (const p of EPISODE_PATTERNS) {
    const m = base.match(p);
    if (m) {
      const start = m.index! + m[1].length;
      return { episode: parseInt(m[2], 10), start, end: start + m[2].length + (m[3]?.length ?? 0) };
    }
  }
  return null;
}

export function episodeFromFilename(name: string): number | null {
  return episodeSpan(name)?.episode ?? null;
}

function tokens(s: string): Set<string> {
  const t = s.toLowerCase()
    .replace(/\b(season|series|part|cour)\s*\d+\b/g, ' ')
    .replace(/\b\d+(st|nd|rd|th)\s+season\b/g, ' ')
    .replace(/第\s*\d+\s*期/g, ' ')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
  return new Set(t ? t.split(/\s+/) : []);
}

function overlap(a: Set<string>, b: Set<string>): number {
  if (!a.size || !b.size) return 0;
  let n = 0;
  for (const x of a) if (b.has(x)) n++;
  return n / Math.max(a.size, b.size);
}

const CJK = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u;

function normalised(s: string): string {
  return [...tokens(s)].join('');
}

function bigrams(s: string): Map<string, number> {
  const m = new Map<string, number>();
  for (let i = 0; i < s.length - 1; i++) {
    const g = s.slice(i, i + 2);
    m.set(g, (m.get(g) ?? 0) + 1);
  }
  return m;
}

function dice(a: string, b: string): number {
  if (a.length < 2 || b.length < 2) return a === b && a.length > 0 ? 1 : 0;
  const ba = bigrams(a);
  const bb = bigrams(b);
  let hit = 0;
  for (const [g, n] of ba) hit += Math.min(n, bb.get(g) ?? 0);
  return (2 * hit) / (a.length - 1 + (b.length - 1));
}

export function titleScore(
  media: MediaInfo,
  entry: { name: string; english_name?: string | null; japanese_name?: string | null },
): number {
  const q = tokens(media.showTitle);
  let best = 0;
  for (const n of [entry.name, entry.english_name, entry.japanese_name]) {
    if (!n) continue;
    let s = overlap(q, tokens(n));
    if (CJK.test(media.showTitle) || CJK.test(n)) {
      s = Math.max(s, dice(normalised(media.showTitle), normalised(n)));
    }
    best = Math.max(best, s);
  }
  return best;
}
