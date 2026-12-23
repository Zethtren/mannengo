import { describe, it, expect, vi, afterEach } from 'vitest';
vi.mock('webextension-polyfill', () => ({ default: { storage: { local: {} } } }));
import { fileSeasonsExclude, seasonOf, stripSeason } from '../../src/jimaku/season';
import { listEntries, searchJimaku } from '../../src/jimaku/client';
import type { MediaInfo } from '../../src/shared/types';

const json = (b: unknown) => new Response(JSON.stringify(b));
afterEach(() => vi.unstubAllGlobals());

describe('seasonOf', () => {
  it.each<[string, number | undefined]>([
    ['Laid-Back Camp Season 2', 2], ['Yuru Camp△ SEASON2', 2], ['Oshi no Ko 2nd Season', 2], ['ゆるキャン△ 第3期', 3], ['Show S2', 2],
    ['Overlord IV', 4], ['Mob Psycho 100 II', 2], ['Konosuba 3', 3], ['Attack on Titan Season 3 Part 2', 3],
    ['Laid-Back Camp', undefined], ['Mob Psycho 100', undefined], ['Kaiju No. 8', undefined], ['Steins;Gate 0', undefined], ['Ranma 1/2', undefined],
  ])('%s → %s', (t, n) => { expect(seasonOf(t)).toBe(n); });
  it('stripSeason leaves the show', () => {
    expect(['Laid-Back Camp Season 2', 'Yuru Camp△ SEASON2', 'Overlord IV', 'Kaiju No. 8'].map(stripSeason)).toEqual(['Laid-Back Camp', 'Yuru Camp△', 'Overlord', 'Kaiju No. 8']);
  });
  it('fileSeasonsExclude is true only when every season in the names is another one', () => {
    expect(fileSeasonsExclude(['ゆるキャン△.S01E11.srt', '[Zoro] Yuru Camp - 11.srt'], 2)).toBe(true);
    expect(fileSeasonsExclude(['X.S01E01.srt', 'X.S02E01.srt'], 2)).toBe(false);
    expect(fileSeasonsExclude(['[Zoro] Yuru Camp - 11.srt'], 2)).toBe(false);
  });
});

describe('Jimaku entry for the right season', () => {
  const ENTRIES = [
    { id: 1, name: 'Yuru Camp△', english_name: 'Laid-Back Camp' },
    { id: 2, name: 'Yuru Camp△ SEASON2', english_name: 'Laid-Back Camp Season 2' },
    { id: 3, name: 'Yuru Camp△ SEASON3', english_name: 'Laid-Back Camp Season 3' },
    { id: 4, name: 'Yuru Camp△ Movie', english_name: 'Laid-Back Camp Movie' },
  ];
  const media = (seasonNumber?: number): MediaInfo => ({ site: 'crunchyroll', url: '', showTitle: 'Laid-Back Camp', episodeNumber: 11, ...(seasonNumber ? { seasonNumber } : {}) });
  const stub = (search: (q: string) => unknown[]) => {
    const f = vi.fn(async (url: string) => (url.includes('/search') ? json(search(new URL(url).searchParams.get('query')!)) : json([{ name: 'x - 11.srt', url: 'u', size: 1 }])));
    vi.stubGlobal('fetch', f);
    return f;
  };
  it.each([[1, 1], [2, 2], [3, 3], [undefined, 1]])('season %s → entry %s, whatever order Jimaku lists them in', async (season, id) => {
    for (const list of [ENTRIES, [...ENTRIES].reverse()]) {
      stub(() => list);
      expect((await searchJimaku('K', media(season)))[0].entryId).toBe(id);
    }
  });
  it('searches again with the season when the first results lack it', async () => {
    const f = stub((q) => (q === 'Laid-Back Camp Season 2' ? [ENTRIES[1]] : [ENTRIES[0]]));
    expect((await searchJimaku('K', media(2)))[0].entryId).toBe(2);
    expect(f).toHaveBeenCalledTimes(3);
  });
  it('finds nothing rather than another season', async () => {
    stub(() => [ENTRIES[0]]);
    expect(await searchJimaku('K', media(2))).toEqual([]);
  });
  it('a typed search follows the season typed, and may settle for another', async () => {
    stub(() => ENTRIES);
    expect((await searchJimaku('K', media(2), 'yuru camp season 3'))[0].entryId).toBe(3);
    stub(() => [ENTRIES[0]]);
    expect((await searchJimaku('K', media(2), 'yuru camp'))[0].entryId).toBe(1);
  });
  it('listEntries groups seasons under one show, best match first', async () => {
    stub(() => [ENTRIES[3], ENTRIES[1], ENTRIES[0]]);
    const got = await listEntries('K', 'Laid-Back Camp');
    expect(got.map((e) => [e.id, e.show, e.season])).toEqual([[1, 'Laid-Back Camp', 1], [2, 'Laid-Back Camp', 2], [4, 'Laid-Back Camp Movie', 1]]);
  });
});
