import type { MediaInfo } from '../shared/types';

export function episodeFromFilename(name: string): number | null {
  const base = name.replace(/\.[A-Za-z0-9]{2,4}$/, '');
  const pats: RegExp[] = [
    /S\d{1,2}\s?E(\d{1,3})(?!\d)/i,
    /第\s*(\d{1,3})\s*[話话回]/,
    /\bEP?\.?\s?(\d{1,3})(?!\d|p\b)/i,
    /\s-\s(\d{1,3})(?:v\d)?(?=\s|\[|\(|$)/,
    /\[(\d{1,3})(?:v\d)?\]/,
    /_(\d{1,3})$/,
  ];
  for (const p of pats) {
    const m = base.match(p);
    if (m) return parseInt(m[1], 10);
  }
  return null;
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

export function titleScore(
  media: MediaInfo,
  entry: { name: string; english_name?: string | null; japanese_name?: string | null },
): number {
  const q = tokens(media.showTitle);
  let best = 0;
  for (const n of [entry.name, entry.english_name, entry.japanese_name]) {
    if (n) best = Math.max(best, overlap(q, tokens(n)));
  }
  return best;
}
