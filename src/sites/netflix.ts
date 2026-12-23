import type { MediaInfo } from '../shared/types';
import type { SiteAdapter } from './adapter';
import { hostIs, largestVideo } from './dom';
import { domCaptionSource } from './domCaptions';

// asbplayer (AGPL-3.0, no code used; github.com/killergerbah/asbplayer @ d096688) reads Netflix subtitles through the
// player API (extension/src/entrypoints/netflix-page.ts) and has no DOM caption selectors, so these
// are the long-standing Netflix timed-text classes. Not yet verified live 2026-12-19.
export const NETFLIX_CAPTION_SELECTORS = ['.player-timedtext-text-container', '.player-timedtext'];

export const netflix: SiteAdapter = {
  id: 'netflix',
  matches: (l) => hostIs(l, /(^|\.)netflix\.com$/),
  findVideo: (doc) => largestVideo(doc),
  mediaInfo(doc): MediaInfo | null {
    // Player chrome: "<show> E5 <episode title>" lives in [data-uia="video-title"] (h4 = show, spans = ep).
    // Not yet verified live 2026-12-19.
    const box = doc.querySelector('[data-uia="video-title"]');
    const show = box?.querySelector('h4')?.textContent?.trim();
    const spans = box ? [...box.querySelectorAll('span')].map((s) => s.textContent?.trim() ?? '') : [];
    const ep = spans.map((s) => s.match(/^(?:E|Ep\.?|Episode)\s*(\d+)$/i)?.[1]).find(Boolean);
    const title = show || box?.textContent?.trim() || doc.title.replace(/\s*[|-]\s*Netflix\s*$/i, '').trim();
    if (!title || /^netflix$/i.test(title)) return null;
    return {
      site: 'netflix', url: doc.location?.href ?? doc.URL, showTitle: title,
      episodeNumber: ep ? Number(ep) : undefined,
      episodeTitle: spans.filter((s) => s && !/^(?:E|Ep\.?|Episode)\s*\d+$/i.test(s)).at(-1),
    };
  },
  attach: (video, store) => ({ ...domCaptionSource(NETFLIX_CAPTION_SELECTORS, video, store), contextComplete: false }),
  // opacity (not display:none) keeps Netflix rendering text into the DOM for us to read.
  nativeCaptionCss: '.player-timedtext { opacity: 0 !important; }',
  capturesMedia: false,
};
