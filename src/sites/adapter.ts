import type { CueStore } from '../subtitles/cueStore';
import type { MediaInfo, SiteId } from '../shared/types';
import { crunchyroll } from './crunchyroll';
import { disney } from './disney';
import { max } from './max';
import { netflix } from './netflix';
import { viki } from './viki';
import { youtube } from './youtube';

export interface Attachment { dispose(): void; contextComplete: boolean }

export interface SiteAdapter {
  id: SiteId;
  matches(location: Location): boolean;
  findVideo(doc: Document): HTMLVideoElement | null;
  mediaInfo(doc: Document): MediaInfo | null;
  /** feeds cues into store; returns dispose. contextComplete=false for DOM sites */
  attach(video: HTMLVideoElement, store: CueStore): Attachment;
  nativeCaptionCss: string;        // hides native captions while overlay is active
  capturesMedia: boolean;          // true only for youtube
}

export const SITE_ADAPTERS: SiteAdapter[] = [youtube, netflix, disney, max, crunchyroll, viki];

export function pickAdapter(location: Location): SiteAdapter | null {
  return SITE_ADAPTERS.find((a) => a.matches(location)) ?? null;
}

export type NavigationReason = 'url' | 'media';

/**
 * Polls url+mediaInfo every second and re-checks on yt-navigate-finish / popstate.
 * reason 'url' = a new page (episode): callers must drop all cues. 'media' = same URL, the
 * page's metadata just finished loading or changed (update MediaInfo only).
 */
export function watchNavigation(
  adapter: SiteAdapter,
  onChange: (media: MediaInfo | null, reason: NavigationReason) => void,
  opts: { intervalMs?: number; doc?: Document } = {},
): () => void {
  const doc = opts.doc ?? document;
  const win = doc.defaultView ?? window;
  const mediaKey = (m: MediaInfo | null) => JSON.stringify(m);
  let url = win.location.href;
  let media = adapter.mediaInfo(doc);
  let key = mediaKey(media);

  const check = () => {
    const nextUrl = win.location.href;
    const nextMedia = adapter.mediaInfo(doc);
    const nextKey = mediaKey(nextMedia);
    if (nextUrl !== url) {
      url = nextUrl; media = nextMedia; key = nextKey;
      onChange(media, 'url');
    } else if (nextKey !== key) {
      media = nextMedia; key = nextKey;
      onChange(media, 'media');
    }
  };

  const timer = setInterval(check, opts.intervalMs ?? 1000);
  win.addEventListener('popstate', check);
  doc.addEventListener('yt-navigate-finish', check);
  win.addEventListener('yt-navigate-finish', check);
  return () => {
    clearInterval(timer);
    win.removeEventListener('popstate', check);
    doc.removeEventListener('yt-navigate-finish', check);
    win.removeEventListener('yt-navigate-finish', check);
  };
}
