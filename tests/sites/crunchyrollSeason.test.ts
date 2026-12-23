import { describe, it, expect, vi, beforeEach } from 'vitest';
const store = vi.hoisted(() => ({ data: {} as Record<string, unknown>, listeners: [] as ((c: object, a: string) => void)[] }));
vi.mock('webextension-polyfill', () => ({ default: { runtime: {}, storage: {
  local: {
    get: async (k: string) => (k in store.data ? { [k]: store.data[k] } : {}),
    set: async (o: Record<string, unknown>) => {
      for (const [k, v] of Object.entries(o)) { store.data[k] = structuredClone(v); store.listeners.forEach((l) => l({ [k]: { newValue: structuredClone(v) } }, 'local')); }
    },
  },
  onChanged: { addListener: (l: never) => store.listeners.push(l), removeListener: () => {} },
} } }));
const send = vi.fn();
vi.mock('../../src/shared/messaging', () => ({ send: (t: string, p: unknown) => send(t, p) }));
import { crunchyroll, parseCrunchyrollMedia } from '../../src/sites/crunchyroll';
import { CueStore } from '../../src/subtitles/cueStore';

const TAB = 'Laid-Back Camp Season 2 Izu Camping!! On the Way - Watch on Crunchyroll';
const head = (title: string, ld?: object) => `<title>${title}</title>${ld ? `<script type="application/ld+json">${JSON.stringify({ '@type': 'TVEpisode', name: 'Izu Camping!! On the Way', episodeNumber: 11, partOfSeries: { name: 'Laid-Back Camp' }, ...ld })}</script>` : ''}`;
const page = (title: string, ld?: object, body = '') => new DOMParser().parseFromString(`<html><head>${head(title, ld)}</head><body>${body}</body></html>`, 'text/html');
const season = (title: string, ld?: object) => parseCrunchyrollMedia(page(title, ld), 'u')?.seasonNumber;

describe('season on the watch page', () => {
  it('comes from the tab title when the metadata has none', () => { expect(season(TAB, {})).toBe(2); });
  it('comes from the season name', () => { expect(season('x', { partOfSeason: { name: 'Laid-Back Camp Season 2' } })).toBe(2); });
  it('a written season beats a bare season number', () => { expect(season(TAB, { partOfSeason: { seasonNumber: 5 } })).toBe(2); });
  it('still uses the season number when nothing is written', () => { expect(season('Laid-Back Camp Izu Camping!! On the Way - Watch on Crunchyroll', { partOfSeason: { seasonNumber: 2 } })).toBe(2); });
  it("ignores another show's leftover tab title, and seasons in the episode title", () => {
    expect(season('Other Show Season 4 Pilot - Watch on Crunchyroll', {})).toBeUndefined();
    expect(season('Laid-Back Camp Season 9 Recap - Watch on Crunchyroll', { name: 'Season 9 Recap' })).toBeUndefined();
  });
  it('reads show, season and episode from the tab and heading alone', () => {
    expect(parseCrunchyrollMedia(page(TAB, undefined, '<h1>E11 - Izu Camping!! On the Way</h1>'), 'u'))
      .toMatchObject({ showTitle: 'Laid-Back Camp', seasonNumber: 2, episodeNumber: 11, episodeTitle: 'Izu Camping!! On the Way' });
  });
});

describe('remembered entry from another season', () => {
  const MEM = 'km:show:crunchyroll:title:laid back camp:s2';
  const f = (entryId: number, name: string) => ({ entryId, name, url: `https://jimaku.cc/${entryId}`, size: 1, episode: 11 });
  const run = async (mem: object) => {
    store.data = { [MEM]: { title: 'Laid-Back Camp', entryId: 1, updatedAt: 1, ...mem } }; store.listeners = [];
    document.head.innerHTML = head(TAB, {}); history.replaceState({}, '', '/');
    send.mockReset(); send.mockImplementation(async (t: string, p: { entryId?: number }) => t === 'tab.id' ? 7 : t === 'jimaku.search' ? [p.entryId === 1 ? f(1, 'X.S01E11.srt') : f(2, 'X.S02E11.srt')] : []);
    const att = crunchyroll.attach(document.createElement('video'), new CueStore());
    await new Promise((r) => setTimeout(r, 20));
    return { att, state: () => store.data['km:crunchyroll:7'] as { files: { entryId: number }[]; episode?: number } };
  };
  beforeEach(() => { document.head.innerHTML = ''; });
  it('is looked up again', async () => { const { att, state } = await run({}); expect(state().files[0].entryId).toBe(2); att.dispose(); });
  it('is kept if the user picked it', async () => { const { att, state } = await run({ picked: true }); expect(state().files[0].entryId).toBe(1); att.dispose(); });
  it('an episode chosen in the popup reloads the same file for that episode (zips)', async () => {
    const { att, state } = await run({});
    store.listeners.forEach((l) => l({ 'km:crunchyroll:7': { newValue: { ...state(), episode: 12 } } }, 'local'));
    await new Promise((r) => setTimeout(r, 10));
    expect(send).toHaveBeenLastCalledWith('jimaku.fetch', { file: state().files[0], episode: 12 });
    att.dispose();
  });
});
