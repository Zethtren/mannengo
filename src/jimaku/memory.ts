import browser from 'webextension-polyfill';
import type { MediaInfo } from '../shared/types';

/**
 * What the user chose for a show (one season), stored in storage.local under `km:show:<id>`.
 * Written only on explicit choices in the toolbar popup; restored by the content script on
 * every episode of the show.
 */
export interface ShowMemory {
  title: string;            // show title, for display
  entryId?: number;         // Jimaku entry: skips the title search next time
  picked?: true;            // the user chose this entry or file themselves: never second-guess it
  query?: string;           // manual Jimaku search the user ran
  release?: string;         // releaseSignature() of the picked file
  offset?: number;          // seconds, applies to every episode
  updatedAt: number;
}

export const SHOW_PREFIX = 'km:show:';

const normTitle = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

/** Crunchyroll series id when known, else the normalised title; plus season (Jimaku has one entry per season). */
export function showKey(media: MediaInfo): string {
  const show = media.seriesId ? `id:${media.seriesId}` : `title:${normTitle(media.showTitle)}`;
  return `${SHOW_PREFIX}${media.site}:${show}:s${media.seasonNumber ?? 1}`;
}

export async function loadShowMemory(media: MediaInfo): Promise<ShowMemory | undefined> {
  const k = showKey(media);
  return (await browser.storage.local.get(k))[k] as ShowMemory | undefined;
}

export async function rememberShow(media: MediaInfo, patch: Partial<Omit<ShowMemory, 'title' | 'updatedAt'>>): Promise<ShowMemory> {
  const next: ShowMemory = { ...(await loadShowMemory(media)), ...patch, title: media.showTitle, updatedAt: Date.now() };
  await browser.storage.local.set({ [showKey(media)]: next });
  return next;
}

export async function forgetShow(media: MediaInfo): Promise<void> {
  await browser.storage.local.remove(showKey(media));
}
