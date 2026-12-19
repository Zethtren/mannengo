import { describe, it, expect, vi, beforeEach } from 'vitest';

const store = new Map<string, unknown>();
const listeners: Array<(c: Record<string, { newValue?: unknown }>, area: string) => void> = [];
vi.mock('webextension-polyfill', () => ({
  default: {
    tabs: { query: async () => [{ id: 7, url: 'https://www.crunchyroll.com/watch/x' }] },
    runtime: { openOptionsPage: async () => {} },
    storage: {
      local: {
        get: async (k: string) => (store.has(k) ? { [k]: structuredClone(store.get(k)) } : {}),
        set: async (o: Record<string, unknown>) => { for (const [k, v] of Object.entries(o)) store.set(k, structuredClone(v)); },
        remove: async (k: string | string[]) => { for (const x of [k].flat()) store.delete(x); },
      },
      onChanged: { addListener: (l: never) => listeners.push(l), removeListener: () => {} },
    },
  },
}));
const send = vi.hoisted(() => ({ fn: async (_t: string, _p?: unknown): Promise<unknown> => ({ ok: true }) }));
vi.mock('../../src/shared/messaging', () => ({ send: (t: string, p: unknown) => send.fn(t, p) }));

import { initPopup } from '../../src/popup';

const KEY = 'km:crunchyroll:7';
const flush = () => new Promise((r) => setTimeout(r, 0));
const file = { entryId: 1, name: 'ep1.srt', url: 'u', size: 1, episode: 1 };

async function mount() {
  document.body.innerHTML = '<div id="app"></div>';
  const root = document.getElementById('app')!;
  await initPopup(root);
  await flush();
  return root;
}

describe('toolbar popup (crunchyroll)', () => {
  beforeEach(() => {
    store.clear(); listeners.length = 0;
    store.set(KEY, { files: [], selectedIndex: 0, offset: 0, status: 'loading' });
  });

  it('does not clobber content-script writes made after the popup opened', async () => {
    const root = await mount();
    const next = { files: [file], selectedIndex: 0, offset: 0, status: 'ready' };
    store.set(KEY, next);
    listeners.forEach((l) => l({ [KEY]: { newValue: next } }, 'local'));
    root.querySelector<HTMLButtonElement>('#offset-plus')!.click();
    await flush();
    expect(store.get(KEY)).toMatchObject({ files: [file], status: 'ready', offset: 0.5 });
  });

  it('keeps a stale in-memory snapshot from overwriting storage', async () => {
    const root = await mount(); // popup snapshot: loading, no files
    store.set(KEY, { files: [file], selectedIndex: 0, offset: 0, status: 'ready' }); // no onChanged delivered
    root.querySelector<HTMLButtonElement>('#offset-plus')!.click();
    await flush();
    expect(store.get(KEY)).toMatchObject({ files: [file], status: 'ready' });
  });

  it('keeps the typed search query across re-renders', async () => {
    const root = await mount();
    root.querySelector<HTMLInputElement>('#search-query')!.value = 'frieren';
    root.querySelector<HTMLButtonElement>('#offset-plus')!.click();
    await flush();
    expect(root.querySelector<HTMLInputElement>('#search-query')!.value).toBe('frieren');
  });

  it('follows storage.local changes only (same area as the content script)', async () => {
    const root = await mount();
    const ready = { files: [file], selectedIndex: 0, offset: 0, status: 'ready' };
    listeners.forEach((l) => l({ [KEY]: { newValue: ready } }, 'session'));
    expect(root.querySelector('#current-file')!.textContent).toBe('Loading subtitles…');
    listeners.forEach((l) => l({ [KEY]: { newValue: ready } }, 'local'));
    expect(root.querySelector('#current-file')!.textContent).toBe('ep1.srt');
  });
});

describe('toolbar popup: episode filter + show memory', () => {
  const media = { site: 'crunchyroll', url: 'u', showTitle: 'Frieren', episodeNumber: 5, seasonNumber: 1, seriesId: 'GG5' };
  const MEM = 'km:show:crunchyroll:id:GG5:s1';
  const jf = (name: string, episode: number | null) => ({ entryId: 42, name, url: `https://jimaku.cc/${name}`, size: 1, episode });
  const files = [jf('[A] Frieren - 05.srt', 5), jf('[B] Frieren - 05.ass', 5), jf('Frieren batch.zip', null), jf('[A] Frieren - 04.srt', 4), jf('[A] Frieren - 06.srt', 6)];
  const options = (root: HTMLElement) => [...root.querySelectorAll<HTMLOptionElement>('#file-select option')].map((o) => o.textContent);

  beforeEach(() => {
    store.clear(); listeners.length = 0;
    send.fn = async () => ({ ok: true });
    store.set(KEY, { files, selectedIndex: 0, offset: 0, status: 'ready', media });
  });

  it("lists only this episode's files (plus zips) until 'show all' is used", async () => {
    const root = await mount();
    expect(options(root)).toEqual(['[A] Frieren - 05.srt', '[B] Frieren - 05.ass', 'Frieren batch.zip']);
    root.querySelector<HTMLButtonElement>('#show-all-files')!.click();
    await flush();
    expect(options(root)).toHaveLength(5);
  });

  it('keeps the selected file listed even if it is another episode', async () => {
    store.set(KEY, { files, selectedIndex: 4, offset: 0, status: 'ready', media });
    const root = await mount();
    expect(options(root)).toContain('[A] Frieren - 06.srt');
    expect(root.querySelector<HTMLSelectElement>('#file-select')!.value).toBe('4');
  });

  it('picking a file remembers entry + release for the show; offset is remembered too', async () => {
    const root = await mount();
    expect(root.querySelector('#remembered')).toBeNull();
    const sel = root.querySelector<HTMLSelectElement>('#file-select')!;
    sel.value = '1';
    sel.dispatchEvent(new Event('change'));
    await flush(); await flush();
    expect(store.get(KEY)).toMatchObject({ selectedIndex: 1 });
    expect(store.get(MEM)).toMatchObject({ title: 'Frieren', entryId: 42, release: '[B] Frieren - ##.ass' });
    root.querySelector<HTMLButtonElement>('#offset-plus')!.click();
    await flush(); await flush();
    expect(store.get(MEM)).toMatchObject({ release: '[B] Frieren - ##.ass', offset: 0.5 });
    expect(root.querySelector('#remembered')!.textContent).toContain('Remembered for Frieren');
  });

  it('a manual search remembers the query and entry', async () => {
    send.fn = async (t) => (t === 'jimaku.search' ? [jf('[C] Frieren - 05.srt', 5)] : { ok: true });
    const root = await mount();
    root.querySelector<HTMLInputElement>('#search-query')!.value = 'sousou no frieren';
    root.querySelector<HTMLButtonElement>('#search-go')!.click();
    await flush(); await flush(); await flush();
    expect(store.get(MEM)).toMatchObject({ query: 'sousou no frieren', entryId: 42 });
  });

  it('Forget clears the memory for this show', async () => {
    store.set(MEM, { title: 'Frieren', entryId: 42, offset: 1, updatedAt: 1 });
    const root = await mount();
    expect(root.querySelector('#remembered')!.textContent).toContain('Remembered for Frieren');
    root.querySelector<HTMLButtonElement>('#forget-show')!.click();
    await flush(); await flush();
    expect(store.has(MEM)).toBe(false);
    expect(root.querySelector('#remembered')).toBeNull();
  });
});
