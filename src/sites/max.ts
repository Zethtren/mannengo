import type { MediaInfo } from '../shared/types';
import type { SiteAdapter } from './adapter';
import { hostIs, largestVideo } from './dom';
import { domCaptionSource } from './domCaptions';

// asbplayer (AGPL-3.0, no code used; github.com/killergerbah/asbplayer @ d096688) reads Max subtitles from the
// manifest (extension/src/entrypoints/hbo-max-page.ts) and has no DOM caption selectors. These are
// Max's caption renderer test ids / class prefixes. Not yet verified live 2026-12-19.
export const MAX_CAPTION_SELECTORS = [
  '[data-testid="CueBoxContainer"]',
  '[data-testid="caption_renderer_overlay"]',
  '[class^="TextCue"], [class*=" TextCue"]',
];

export const max: SiteAdapter = {
  id: 'max',
  matches: (l) => hostIs(l, /(^|\.)(hbo)?max\.com$/),
  findVideo: (doc) => largestVideo(doc),
  mediaInfo(doc): MediaInfo | null {
    // Player header test ids. Not yet verified live 2026-12-19.
    const show = doc.querySelector('[data-testid="player-ux-asset-title"]')?.textContent?.trim()
      || doc.title.replace(/\s*[|•-]\s*(HBO\s*)?Max\s*$/i, '').trim();
    if (!show || /^(hbo\s*)?max$/i.test(show)) return null;
    const sub = doc.querySelector('[data-testid="player-ux-asset-subtitle"]')?.textContent?.trim() ?? '';
    const m = sub.match(/S\s*(\d+)\s*[:,]?\s*E\s*(\d+)\s*[:.-]?\s*(.*)$/i);
    return {
      site: 'max', url: doc.location?.href ?? doc.URL, showTitle: show,
      seasonNumber: m ? Number(m[1]) : undefined, episodeNumber: m ? Number(m[2]) : undefined,
      episodeTitle: m?.[3]?.trim() || undefined,
    };
  },
  attach: (video, store) => ({ ...domCaptionSource(MAX_CAPTION_SELECTORS, video, store), contextComplete: false }),
  nativeCaptionCss: '[data-testid="CueBoxContainer"], [data-testid="caption_renderer_overlay"] { opacity: 0 !important; }',
  capturesMedia: false,
};
