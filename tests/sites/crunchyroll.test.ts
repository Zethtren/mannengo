import { describe, it, expect, vi, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

type Listener = (changes: Record<string, { newValue?: unknown; oldValue?: unknown }>, area: string) => void;
const { store, listeners, session } = vi.hoisted(() => {
  const store: Record<string, unknown> = {};
  const listeners = new Set<Listener>();
  const session = {
    get: async (k: string) => (k in store ? { [k]: store[k] } : {}),
    set: async (o: Record<string, unknown>) => {
      const changes: Record<string, { newValue?: unknown; oldValue?: unknown }> = {};
      for (const [k, v] of Object.entries(o)) {
        changes[k] = { oldValue: store[k], newValue: structuredClone(v) };
        store[k] = structuredClone(v);
      }
      for (const l of listeners) l(changes, 'local');
    },
  };
  return { store, listeners, session };
});
vi.mock('webextension-polyfill', () => ({
  default: {
    storage: {
      local: session,
      onChanged: { addListener: (l: Listener) => listeners.add(l), removeListener: (l: Listener) => listeners.delete(l) },
    },
    runtime: { getURL: (p: string) => p },
  },
}));

const send = vi.fn();
vi.mock('../../src/shared/messaging', () => ({ send: (t: string, p: unknown) => send(t, p) }));

import { CueStore } from '../../src/subtitles/cueStore';
import { crunchyroll, parseCrunchyrollMedia } from '../../src/sites/crunchyroll';
import { UserFacingError, type JimakuFile } from '../../src/shared/types';
import type { CrunchyrollState } from '../../src/popup/crunchyrollState';

const html = readFileSync(join(__dirname, '../fixtures/sites/crunchyroll-watch.html'), 'utf8');
const parse = (s: string) => new DOMParser().parseFromString(s, 'text/html');
const wait = (ms = 0) => new Promise((r) => setTimeout(r, ms));

describe('crunchyroll mediaInfo', () => {
  it('parses series title and episode number from JSON-LD', () => {
    const m = parseCrunchyrollMedia(parse(html), 'https://www.crunchyroll.com/watch/GG1U2J1KV/x')!;
    expect(m.episodeNumber).toBe(5);
    expect(m.seasonNumber).toBe(1);
    expect(m.showTitle).toBe("Frieren: Beyond Journey's End");
    expect(m.episodeTitle).toBe('Phantoms of the Dead');
    expect(m.site).toBe('crunchyroll');
    expect(m.seriesId).toBe('GG5H5XQX4');
  });

  it('falls back to og:title, then document.title', () => {
    const noLd = parse(html.replace(/<script type="application\/ld\+json">[\s\S]*?<\/script>/, ''));
    expect(parseCrunchyrollMedia(noLd, 'u')).toMatchObject({ showTitle: "Frieren: Beyond Journey's End", episodeNumber: 5, episodeTitle: 'Phantoms of the Dead' });
    noLd.querySelector('meta[property="og:title"]')!.remove();
    expect(parseCrunchyrollMedia(noLd, 'u')).toMatchObject({ showTitle: "Frieren: Beyond Journey's End", episodeNumber: 5, seasonNumber: 1 });
  });

  it('rejects metadata describing another episode (stale og:url after SPA navigation)', () => {
    expect(parseCrunchyrollMedia(parse(html), 'https://www.crunchyroll.com/watch/NEXT123/next')).toBeNull();
    expect(parseCrunchyrollMedia(parse(html), 'https://www.crunchyroll.com/watch/GG1U2J1KV/other-slug')).not.toBeNull();
  });

  it('returns null with nothing usable', () => {
    expect(parseCrunchyrollMedia(parse('<title>Crunchyroll</title>'), 'u')).toBeNull();
    expect(crunchyroll.mediaInfo(parse('<html></html>'))).toBeNull();
  });
});

describe('crunchyroll attach', () => {
  const files: JimakuFile[] = [
    { entryId: 1, name: 'a.srt', url: 'https://jimaku.cc/a', size: 1, episode: 5 },
    { entryId: 1, name: 'b.srt', url: 'https://jimaku.cc/b', size: 1, episode: 5 },
  ];
  const key = 'km:crunchyroll:7';
  const state = () => store[key] as CrunchyrollState;

  beforeEach(() => {
    for (const k of Object.keys(store)) delete store[k];
    send.mockReset();
    const head = parse(html).head.innerHTML;
    document.head.innerHTML = head;
    history.replaceState({}, '', '/watch/GG1U2J1KV/phantoms-of-the-dead');
  });

  it('searches Jimaku, loads the first file, and follows popup changes to selectedIndex/offset', async () => {
    send.mockImplementation(async (type: string, p: { file?: JimakuFile }) => {
      if (type === 'tab.id') return 7;
      if (type === 'jimaku.search') return files;
      if (type === 'jimaku.fetch') return [{ start: 1, end: 2, text: p.file!.name }];
      throw new Error(type);
    });
    const cues = new CueStore();
    const att = crunchyroll.attach(document.createElement('video'), cues);
    expect(att.contextComplete).toBe(true);
    await wait(10);
    expect(send).toHaveBeenCalledWith('jimaku.search', { media: expect.objectContaining({ episodeNumber: 5 }) });
    expect(state()).toMatchObject({ status: 'ready', selectedIndex: 0, files, offset: 0 });
    expect(cues.at(1.5)?.text).toBe('a.srt');
    expect(send).toHaveBeenCalledWith('jimaku.fetch', { file: files[0], episode: 5 });

    await session.set({ [key]: { ...state(), selectedIndex: 1, offset: 2 } });
    await wait(10);
    expect(cues.offset).toBe(2);
    expect(cues.at(3.5)?.text).toBe('b.srt');

    att.dispose();
    await session.set({ [key]: { ...state(), selectedIndex: 0 } });
    await wait(10);
    expect(cues.at(3.5)?.text).toBe('b.srt');
  });

  it('writes status none when Jimaku has no files, and error on UserFacingError', async () => {
    send.mockImplementation(async (type: string) => (type === 'tab.id' ? 7 : []));
    let att = crunchyroll.attach(document.createElement('video'), new CueStore());
    await wait(10);
    expect(state()).toMatchObject({ status: 'none', files: [] });
    att.dispose();

    send.mockImplementation(async (type: string) => {
      if (type === 'tab.id') return 7;
      throw new UserFacingError('Add your Jimaku API key in Settings');
    });
    att = crunchyroll.attach(document.createElement('video'), new CueStore());
    await wait(10);
    expect(state()).toMatchObject({ status: 'error', error: 'Add your Jimaku API key in Settings' });
    att.dispose();
  });

  it('waits for metadata matching the current episode before searching Jimaku', async () => {
    history.replaceState({}, '', '/watch/NEXT123/next');
    send.mockImplementation(async (type: string) => (type === 'tab.id' ? 7 : []));
    const att = crunchyroll.attach(document.createElement('video'), new CueStore());
    await wait(700);
    expect(send).not.toHaveBeenCalledWith('jimaku.search', expect.anything());
    document.head.querySelector('script[type="application/ld+json"]')!.remove();
    document.head.querySelector('meta[property="og:url"]')!.setAttribute('content', 'https://www.crunchyroll.com/watch/NEXT123/next');
    await wait(700);
    expect(send).toHaveBeenCalledWith('jimaku.search', { media: expect.objectContaining({ episodeNumber: 5 }) });
    att.dispose();
  });

  it('a failing jimaku.fetch is tried once and reported, not retried in a loop', async () => {
    send.mockImplementation(async (type: string) => {
      if (type === 'tab.id') return 7;
      if (type === 'jimaku.search') return files;
      throw new UserFacingError('Jimaku download failed');
    });
    const att = crunchyroll.attach(document.createElement('video'), new CueStore());
    await wait(50);
    expect(send.mock.calls.filter((c) => c[0] === 'jimaku.fetch')).toHaveLength(1);
    expect(state()).toMatchObject({ status: 'error', error: 'Jimaku download failed' });
    att.dispose();
  });

  it('restores the remembered entry, release and offset without writing memory itself', async () => {
    const showKey = 'km:show:crunchyroll:id:GG5H5XQX4:s1';
    store[showKey] = { title: 'Frieren', entryId: 42, release: '[B] Frieren - ##.srt', offset: 1.5, updatedAt: 1 };
    const mine: JimakuFile[] = [
      { entryId: 42, name: '[A] Frieren - 05.srt', url: 'https://jimaku.cc/a5', size: 1, episode: 5 },
      { entryId: 42, name: '[B] Frieren - 05.srt', url: 'https://jimaku.cc/b5', size: 1, episode: 5 },
    ];
    send.mockImplementation(async (type: string, p: { file?: JimakuFile }) => {
      if (type === 'tab.id') return 7;
      if (type === 'jimaku.search') return mine;
      if (type === 'jimaku.fetch') return [{ start: 1, end: 2, text: p.file!.name }];
      throw new Error(type);
    });
    const cues = new CueStore();
    const att = crunchyroll.attach(document.createElement('video'), cues);
    await wait(20);
    expect(send).toHaveBeenCalledWith('jimaku.search', { media: expect.objectContaining({ seriesId: 'GG5H5XQX4' }), entryId: 42 });
    expect(send).toHaveBeenCalledWith('jimaku.fetch', { file: mine[1], episode: 5 });
    expect(state()).toMatchObject({ selectedIndex: 1, offset: 1.5, status: 'ready' });
    expect(cues.offset).toBe(1.5);
    expect(store[showKey]).toEqual({ title: 'Frieren', entryId: 42, release: '[B] Frieren - ##.srt', offset: 1.5, updatedAt: 1 });
    att.dispose();
  });

  it('does not remember auto-picks', async () => {
    send.mockImplementation(async (type: string) => (type === 'tab.id' ? 7 : type === 'jimaku.search' ? files : []));
    const att = crunchyroll.attach(document.createElement('video'), new CueStore());
    await wait(20);
    expect(Object.keys(store).filter((k) => k.startsWith('km:show:'))).toEqual([]);
    att.dispose();
  });
});
