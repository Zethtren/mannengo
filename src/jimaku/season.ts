// Season numbers written in titles. Jimaku (like AniList) has one entry per season.

/** Unambiguous wording: Season 2, SEASON2, 2nd Season, 第2期, S2. */
const WRITTEN = [
  /\bseason\s*(\d{1,2})\b/i,
  /\b(\d{1,2})(?:st|nd|rd|th)\s+season\b/i,
  /第?\s*(\d{1,2})\s*期/,
  /\bS(\d{1,2})\b(?!\s*E\d)/i,
];
/** A bare number at the end: "Overlord IV", "Konosuba 3"; not "Kaiju No. 8" or "Mob Psycho 100". */
const TRAILING = /(?<!\bno\.?)\s+(II|III|IV|[2-9])$/i;
const ROMAN: Record<string, number> = { II: 2, III: 3, IV: 4 };

export function writtenSeason(title: string): number | undefined {
  for (const p of WRITTEN) {
    const m = title.match(p);
    if (m) return Number(m[1]);
  }
  return undefined;
}

/** The season a show title names; undefined if it names none (usually season 1). */
export function seasonOf(title: string): number | undefined {
  const m = title.trim().match(TRAILING);
  return writtenSeason(title) ?? (m ? ROMAN[m[1].toUpperCase()] ?? Number(m[1]) : undefined);
}

/** The title without its season. */
export function stripSeason(title: string): string {
  const s = WRITTEN.reduce((t, p) => t.replace(p, ' '), title).replace(/\s+/g, ' ').trim();
  return (s === title.trim() ? s.replace(TRAILING, '') : s).trim() || title.trim();
}

/** True if filenames name seasons (S01E11) and none of them is `season`. */
export function fileSeasonsExclude(names: string[], season: number): boolean {
  const found = names.map((n) => n.match(/S(\d{1,2})\s?E\d/i)).filter((m) => m !== null).map((m) => Number(m[1]));
  return found.length > 0 && !found.includes(season);
}
