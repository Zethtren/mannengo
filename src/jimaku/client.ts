import { unzipSync } from 'fflate';
import type { Cue, JimakuEntry, JimakuFile, MediaInfo } from '../shared/types';
import { UserFacingError } from '../shared/types';
import { parseSubtitles } from '../subtitles/parse';
import { episodeFromFilename, titleScore } from './match';
import { seasonOf, stripSeason } from './season';

const BASE = 'https://jimaku.cc/api';
const EXT_RANK: Record<string, number> = { srt: 0, ass: 1, vtt: 2, zip: 3 };

interface Entry { id: number; name: string; english_name?: string | null; japanese_name?: string | null }
interface FileEntry { name: string; url: string; size: number }

const BAD_KEY = () => new UserFacingError('Jimaku rejected the API key', 'Check your key in Settings → Subtitles');

function requireKey(key: string): void {
  if (!key.trim()) throw new UserFacingError('Jimaku API key missing', 'Add your key in Settings → Subtitles');
}

async function get(key: string, url: string): Promise<Response> {
  let res: Response;
  try {
    let host = '';
    try { host = new URL(url).hostname; } catch { /* relative or invalid: no auth */ }
    const trusted = host === 'jimaku.cc' || host.endsWith('.jimaku.cc');
    res = await fetch(url, trusted ? { headers: { Authorization: key } } : {});
  } catch {
    throw new UserFacingError('Could not reach Jimaku', 'Check your internet connection');
  }
  if (res.status === 401) throw BAD_KEY();
  if (res.status === 429) throw new UserFacingError('Jimaku rate limit reached', 'Wait a moment and try again');
  if (!res.ok) throw new UserFacingError(`Jimaku error (HTTP ${res.status})`);
  return res;
}

const extOf = (n: string) => n.toLowerCase().split('.').pop() ?? '';

const namesOf = (e: Entry): string[] => [e.english_name, e.name, e.japanese_name].filter((n): n is string => !!n);
/** An entry that names no season is the first one. */
const entrySeason = (e: Entry): number => namesOf(e).map(seasonOf).find((n) => n !== undefined) ?? 1;
/** Title match ignoring seasons, which are compared separately. */
const score = (showTitle: string, e: Entry): number => {
  const bare = (n?: string | null) => (n ? stripSeason(n) : n);
  return titleScore({ site: 'crunchyroll', url: '', showTitle: stripSeason(showTitle) },
    { name: stripSeason(e.name), english_name: bare(e.english_name), japanese_name: bare(e.japanese_name) });
};

async function searchEntries(key: string, query: string): Promise<Entry[]> {
  return (await (await get(key, `${BASE}/entries/search?anime=true&query=${encodeURIComponent(query)}`)).json()) as Entry[];
}

/** Best title match of the wanted season; without one, the best title match, earliest season first. */
function pickEntry(entries: Entry[], title: string, season: number | undefined): Entry | undefined {
  return entries
    .map((e) => ({ e, s: score(title, e), season: entrySeason(e) }))
    .filter((x) => x.s >= 0.5 && (season === undefined || x.season === season))
    .sort((a, b) => b.s - a.s || a.season - b.season)[0]?.e;
}

/** Everything Jimaku finds for `query`, best title match first, then by season. */
export async function listEntries(key: string, query: string): Promise<JimakuEntry[]> {
  requireKey(key);
  const found = (await searchEntries(key, query)).map((e) => ({ e, s: score(query, e), base: stripSeason(e.name).toLowerCase(), season: entrySeason(e) }));
  // Seasons are grouped by romaji name, which every entry has, and labelled with one name per group.
  const labels = new Map<string, string>();
  for (const x of [...found].sort((a, b) => a.season - b.season)) {
    if (!labels.has(x.base)) labels.set(x.base, stripSeason(x.e.english_name || x.e.name));
  }
  return found.sort((a, b) => b.s - a.s || a.season - b.season)
    .map((x) => ({ id: x.e.id, name: x.e.name, show: labels.get(x.base)!, season: x.season }));
}

/**
 * This episode's files. Never another season's: if Jimaku doesn't have the season, the result is
 * empty. A `query` the user typed is looser: it follows the season typed, else takes what fits best.
 */
export async function searchJimaku(key: string, media: MediaInfo, query?: string, entryId?: number): Promise<JimakuFile[]> {
  requireKey(key);
  if (entryId !== undefined) {
    try {
      return rankFiles(entryId, (await (await get(key, `${BASE}/entries/${entryId}/files`)).json()) as FileEntry[], media);
    } catch (e) {
      if (e instanceof UserFacingError && e.message === BAD_KEY().message) throw e;
      // Entry removed or unreachable: fall back to the title search.
    }
  }
  const title = query ?? media.showTitle;
  const season = (query ? seasonOf(query) : undefined) ?? media.seasonNumber;
  const entries = await searchEntries(key, title);
  let best = pickEntry(entries, title, season);
  if (!best && query) best = pickEntry(entries, title, undefined);
  if (!best && !query && season !== undefined && season > 1) {
    best = pickEntry(await searchEntries(key, `${title} Season ${season}`), title, season);
  }
  if (!best) return [];
  return rankFiles(best.id, (await (await get(key, `${BASE}/entries/${best.id}/files`)).json()) as FileEntry[], media);
}

/** This episode first, then srt < ass < vtt < zip, then Jimaku's order. */
function rankFiles(entryId: number, files: FileEntry[], media: MediaInfo): JimakuFile[] {
  const want = media.episodeNumber ?? null;
  return files
    .map((f, i) => {
      const file: JimakuFile = { entryId, name: f.name, url: f.url, size: f.size, episode: episodeFromFilename(f.name) };
      return { file, i, hit: want !== null && file.episode === want ? 0 : 1, ext: EXT_RANK[extOf(f.name)] ?? 9 };
    })
    .sort((a, b) => a.hit - b.hit || a.ext - b.ext || a.i - b.i)
    .map((x) => x.file);
}

function decode(bytes: Uint8Array): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder('shift_jis').decode(bytes);
  }
}

export async function fetchJimakuCues(
  key: string,
  file: JimakuFile,
  episode: number | null,
  parse: (text: string, filename: string) => Cue[] = parseSubtitles,
): Promise<Cue[]> {
  requireKey(key);
  const res = await get(key, file.url);
  let bytes = new Uint8Array(await res.arrayBuffer());
  let name = file.name;
  if (extOf(name) === 'zip') {
    const files = unzipSync(bytes);
    const names = Object.keys(files).filter(
      (n) =>
        ['srt', 'ass', 'vtt'].includes(extOf(n)) &&
        !n.startsWith('__MACOSX/') &&
        !n.includes('/__MACOSX/') &&
        !n.split('/').pop()!.startsWith('.'),
    );
    if (!names.length) throw new UserFacingError('No subtitle files found in zip');
    const pick =
      (episode !== null && names.find((n) => episodeFromFilename(n.split('/').pop()!) === episode)) ||
      (names.length === 1 ? names[0] : null);
    if (!pick) throw new UserFacingError('Could not find this episode in the zip', 'Pick a file manually');
    name = pick;
    bytes = files[pick];
  }
  return parse(decode(bytes), name);
}
