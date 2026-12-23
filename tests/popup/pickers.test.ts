import { describe, it, expect, vi, beforeEach } from 'vitest';
const store = new Map<string, unknown>();
vi.mock('webextension-polyfill', () => ({ default: {
  tabs: { query: async () => [{ id: 7, url: 'https://www.crunchyroll.com/watch/x' }] }, runtime: {},
  storage: {
    local: {
      get: async (k: string) => (store.has(k) ? { [k]: structuredClone(store.get(k)) } : {}),
      set: async (o: Record<string, unknown>) => { for (const [k, v] of Object.entries(o)) store.set(k, structuredClone(v)); },
      remove: async (k: string) => { store.delete(k); },
    },
    onChanged: { addListener: () => {}, removeListener: () => {} },
  },
} }));
const send = vi.fn();
vi.mock('../../src/shared/messaging', () => ({ send: (t: string, p: unknown) => send(t, p) }));
import { initPopup } from '../../src/popup';

const KEY = 'km:crunchyroll:7', MEM = 'km:show:crunchyroll:id:GR:s2';
const media = { site: 'crunchyroll', url: 'u', showTitle: 'Laid-Back Camp', episodeNumber: 11, seasonNumber: 2, seriesId: 'GR' };
const jf = (entryId: number, episode: number | null, name = `S${entryId} - ${episode}.srt`) => ({ entryId, name, url: `${entryId}/${name}`, size: 1, episode });
const ENTRIES = [
  { id: 1, name: 'Yuru Camp', show: 'Laid-Back Camp', season: 1 }, { id: 2, name: 'Yuru Camp SEASON2', show: 'Laid-Back Camp', season: 2 },
  { id: 9, name: 'Room Camp', show: 'Room Camp', season: 1 },
];
const flush = async () => { for (let i = 0; i < 8; i++) await new Promise((r) => setTimeout(r, 0)); };
let root: HTMLElement;
const sel = (id: string) => root.querySelector<HTMLSelectElement>(`#${id}`)!;
const labels = (id: string) => [...sel(id).options].map((o) => o.textContent);
const choose = async (id: string, label: string) => { const s = sel(id); s.value = [...s.options].find((o) => o.textContent === label)!.value; s.dispatchEvent(new Event('change')); await flush(); };
const mount = async (state: object) => {
  store.set(KEY, { selectedIndex: 0, offset: 0, status: 'ready', media, files: [], ...state });
  document.body.innerHTML = '<div id="app"></div>'; root = document.getElementById('app')!;
  await initPopup(root); await flush();
};
beforeEach(() => {
  store.clear(); send.mockReset();
  send.mockImplementation(async (t: string, p: { entryId?: number }) => t === 'jimaku.entries' ? ENTRIES : t === 'jimaku.search' ? [jf(p.entryId!, 11), jf(p.entryId!, 12)] : { ok: true });
});

describe('show / season / episode dropdowns', () => {
  it('default to what was found', async () => {
    await mount({ files: [jf(2, 11), jf(2, 12)] });
    expect([labels('show-select'), labels('season-select'), labels('episode-select')]).toEqual([['Laid-Back Camp', 'Room Camp'], ['Season 1', 'Season 2'], ['Episode 11', 'Episode 12']]);
    expect(['show-select', 'season-select', 'episode-select'].map((id) => sel(id).selectedOptions[0].textContent)).toEqual(['Laid-Back Camp', 'Season 2', 'Episode 11']);
  });
  it('changing season loads that entry and remembers it as the user\'s pick', async () => {
    await mount({ files: [jf(2, 11)] });
    await choose('season-select', 'Season 1');
    expect(send).toHaveBeenCalledWith('jimaku.search', { media, entryId: 1 });
    expect(store.get(KEY)).toMatchObject({ files: [{ entryId: 1 }, { entryId: 1 }], status: 'ready' });
    expect(store.get(MEM)).toMatchObject({ entryId: 1, picked: true });
  });
  it('changing show goes to its closest season', async () => {
    await mount({ files: [jf(2, 11)] });
    await choose('show-select', 'Room Camp');
    expect(store.get(MEM)).toMatchObject({ entryId: 9 });
  });
  it('changing episode selects its file, for this video only', async () => {
    await mount({ files: [jf(2, 11), jf(2, 12)] });
    await choose('episode-select', 'Episode 12');
    expect(store.get(KEY)).toMatchObject({ selectedIndex: 1, episode: 12 });
    expect(store.has(MEM)).toBe(false);
    expect(labels('file-select')).toEqual(['S2 - 12.srt']);
  });
  it('a zip offers episodes even though its name has none', async () => {
    await mount({ files: [jf(2, null, 'batch.zip')] });
    expect(sel('episode-select').selectedOptions[0].textContent).toBe('Episode 11');
    await choose('episode-select', 'Episode 3');
    expect(store.get(KEY)).toMatchObject({ selectedIndex: 0, episode: 3 });
  });
  it('when nothing was found, says which season is missing and still lets you choose', async () => {
    await mount({ status: 'none' });
    expect(sel('season-select').selectedOptions[0].textContent).toBe('Choose a season…');
    await choose('season-select', 'Season 1');
    expect(store.get(KEY)).toMatchObject({ status: 'ready', files: [{ entryId: 1 }, { entryId: 1 }] });
  });
  it('shows no dropdowns for shows when Jimaku cannot be reached', async () => {
    send.mockImplementation(async (t: string) => { if (t === 'jimaku.entries') throw new Error('offline'); return { ok: true }; });
    await mount({ files: [jf(2, 11)] });
    expect(sel('show-select')).toBeNull();
    expect(root.querySelector('#current-file')!.textContent).toBe('S2 - 11.srt');
  });
});
