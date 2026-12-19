import { describe, it, expect, vi, beforeEach } from 'vitest';

const store = vi.hoisted(() => new Map<string, unknown>());
vi.mock('webextension-polyfill', () => ({
  default: {
    storage: {
      local: {
        get: async (k: string | null) => (k === null ? Object.fromEntries(store) : store.has(k) ? { [k]: structuredClone(store.get(k)) } : {}),
        set: async (o: Record<string, unknown>) => { for (const [k, v] of Object.entries(o)) store.set(k, structuredClone(v)); },
        remove: async (k: string | string[]) => { for (const x of [k].flat()) store.delete(x); },
      },
    },
  },
}));

import { showKey, loadShowMemory, rememberShow, forgetShow } from '../../src/jimaku/memory';
import type { MediaInfo } from '../../src/shared/types';

const media: MediaInfo = { site: 'crunchyroll', url: 'u', showTitle: "Frieren: Beyond Journey's End", episodeNumber: 3, seasonNumber: 1 };

describe('show memory', () => {
  beforeEach(() => store.clear());

  it('keys by Crunchyroll series id + season when known, else a normalised title', () => {
    expect(showKey({ ...media, seriesId: 'GG5H5XQX4' })).toBe('km:show:crunchyroll:id:GG5H5XQX4:s1');
    expect(showKey({ ...media, seriesId: 'GG5H5XQX4', seasonNumber: 2 })).toBe('km:show:crunchyroll:id:GG5H5XQX4:s2');
    expect(showKey(media)).toBe(showKey({ ...media, showTitle: "  frieren - beyond journey's END ", episodeNumber: 9 }));
    expect(showKey({ ...media, seasonNumber: undefined })).toBe(showKey(media)); // unknown season = 1
  });

  it('merges patches and restores them for later episodes', async () => {
    expect(await loadShowMemory(media)).toBeUndefined();
    await rememberShow(media, { entryId: 7, release: '[A] Foo - ##.srt' });
    await rememberShow({ ...media, episodeNumber: 4 }, { offset: 1.5 });
    expect(await loadShowMemory({ ...media, episodeNumber: 8 })).toMatchObject({
      title: media.showTitle, entryId: 7, release: '[A] Foo - ##.srt', offset: 1.5,
    });
  });

  it('forget removes it', async () => {
    await rememberShow(media, { offset: 1 });
    await forgetShow(media);
    expect(await loadShowMemory(media)).toBeUndefined();
  });
});
