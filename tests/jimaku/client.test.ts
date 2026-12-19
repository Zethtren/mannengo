import { describe, it, expect, vi, afterEach } from 'vitest';
import { zipSync, strToU8 } from 'fflate';
import { searchJimaku, fetchJimakuCues } from '../../src/jimaku/client';
import { UserFacingError } from '../../src/shared/types';
const media = { site: 'crunchyroll' as const, url: '', showTitle: 'Sousou no Frieren', episodeNumber: 5 };
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status });
afterEach(() => vi.unstubAllGlobals());

describe('searchJimaku', () => {
  it('sorts exact episode + srt first and sends auth header', async () => {
    const f = vi.fn(async (url: string, _init?: RequestInit) => url.includes('/search')
      ? json([{ id: 7, name: 'Sousou no Frieren' }])
      : json([
        { name: 'ep04.srt', url: 'u4', size: 1 }, { name: 'Frieren - 05.ass', url: 'u5a', size: 1 },
        { name: 'Frieren - 05.srt', url: 'u5s', size: 1 }, { name: 'Frieren - 05.zip', url: 'u5z', size: 1 },
      ]));
    vi.stubGlobal('fetch', f);
    const r = await searchJimaku('KEY', media);
    expect(r[0]).toMatchObject({ name: 'Frieren - 05.srt', episode: 5, entryId: 7 });
    expect(r.map((x) => x.url)).toEqual(['u5s', 'u5a', 'u5z', 'u4']);
    expect(f.mock.calls[0][0]).toBe('https://jimaku.cc/api/entries/search?anime=true&query=Sousou%20no%20Frieren');
    expect((f.mock.calls[0][1] as RequestInit).headers).toEqual({ Authorization: 'KEY' });
    expect(f.mock.calls[1][0]).toBe('https://jimaku.cc/api/entries/7/files');
  });
  it('with a remembered entryId skips the title search', async () => {
    const f = vi.fn(async (_url: string, _init?: RequestInit) => json([{ name: 'Frieren - 05.srt', url: 'u5', size: 1 }]));
    vi.stubGlobal('fetch', f);
    const r = await searchJimaku('KEY', media, undefined, 42);
    expect(f).toHaveBeenCalledTimes(1);
    expect(f.mock.calls[0][0]).toBe('https://jimaku.cc/api/entries/42/files');
    expect(r[0]).toMatchObject({ entryId: 42, episode: 5 });
  });
  it('falls back to the title search when the remembered entry is gone', async () => {
    const f = vi.fn(async (url: string) => url.includes('/entries/42/') ? json({}, 404)
      : url.includes('/search') ? json([{ id: 7, name: 'Sousou no Frieren' }]) : json([{ name: 'a - 05.srt', url: 'u', size: 1 }]));
    vi.stubGlobal('fetch', f);
    expect((await searchJimaku('KEY', media, undefined, 42))[0]).toMatchObject({ entryId: 7 });
  });
  it('returns [] when no entry scores >= 0.5', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json([{ id: 1, name: 'Naruto' }])));
    expect(await searchJimaku('K', media)).toEqual([]);
  });
  it('401 -> UserFacingError', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json({}, 401)));
    await expect(searchJimaku('K', media)).rejects.toBeInstanceOf(UserFacingError);
  });
  it('empty key -> UserFacingError', async () => {
    await expect(searchJimaku('', media)).rejects.toMatchObject({ message: 'Jimaku API key missing', fix: 'Add your key in Settings → Subtitles' });
  });
});

describe('fetchJimakuCues', () => {
  const file = { entryId: 1, name: 'pack.zip', url: 'z', size: 1, episode: null };
  it('picks the right episode from a zip', async () => {
    const zip = zipSync({ 'Show - 04.srt': strToU8('four'), 'Show - 05.srt': strToU8('五') });
    vi.stubGlobal('fetch', vi.fn(async () => new Response(zip)));
    const parse = vi.fn((t: string, _n: string) => [{ start: 0, end: 1, text: t }]);
    expect(await fetchJimakuCues('K', file, 5, parse)).toEqual([{ start: 0, end: 1, text: '五' }]);
    expect(parse.mock.calls[0][1]).toBe('Show - 05.srt');
  });
  it('does not send Authorization to non-jimaku hosts', async () => {
    const f = vi.fn(async (_u: string, _i?: RequestInit) => new Response('x'));
    vi.stubGlobal('fetch', f);
    await fetchJimakuCues('K', { ...file, name: 'a.srt', url: 'https://evil.example/a.srt' }, null, () => []);
    expect(f.mock.calls[0][1]?.headers).toBeUndefined();
    await fetchJimakuCues('K', { ...file, name: 'a.srt', url: 'https://jimaku.cc/a.srt' }, null, () => []);
    expect(f.mock.calls[1][1]?.headers).toEqual({ Authorization: 'K' });
  });
  it('ignores __MACOSX and dot files in zips', async () => {
    const zip = zipSync({
      '__MACOSX/._Show - 05.srt': strToU8('junk'), '._Show - 05.srt': strToU8('junk'), 'Show - 05.srt': strToU8('real'),
    });
    vi.stubGlobal('fetch', vi.fn(async () => new Response(zip)));
    const parse = vi.fn((t: string, _n: string) => [{ start: 0, end: 1, text: t }]);
    expect((await fetchJimakuCues('K', file, 5, parse))[0].text).toBe('real');
  });
  it('falls back to Shift_JIS', async () => {
    const sjis = new Uint8Array([0x82, 0xa0]); // あ
    vi.stubGlobal('fetch', vi.fn(async () => new Response(sjis)));
    const parse = vi.fn((t: string, _n: string) => [{ start: 0, end: 1, text: t }]);
    const r = await fetchJimakuCues('K', { ...file, name: 'a.srt' }, null, parse);
    expect(r[0].text).toBe('あ');
  });
});
