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
      },
      onChanged: { addListener: (l: never) => listeners.push(l), removeListener: () => {} },
    },
  },
}));
vi.mock('../../src/shared/messaging', () => ({ send: async () => ({ ok: true }) }));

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
