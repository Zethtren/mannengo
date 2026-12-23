import type { MediaInfo } from '../shared/types';
import type { SiteAdapter } from './adapter';
import { hostIs, largestVideo } from './dom';
import { domCaptionSource } from './domCaptions';

// asbplayer (AGPL-3.0, no code used; github.com/killergerbah/asbplayer @ d096688) reads Disney+ subtitles from the
// m3u8 playlist (extension/src/entrypoints/disney-plus-page.ts) and only borrows its
// "searchShadowRootsForVideoElements" hint (pages.json); there are no DOM caption selectors there.
// These are the DSS / Hive subtitle renderer classes. Not yet verified live 2026-12-19.
export const DISNEY_CAPTION_SELECTORS = [
  '.dss-subtitle-renderer-cue-window',
  '.hive-subtitle-renderer-line',
  '.dss-subtitle-renderer-cue',
];

export const disney: SiteAdapter = {
  id: 'disney',
  matches: (l) => hostIs(l, /(^|\.)disneyplus\.com$/),
  findVideo: (doc) => largestVideo(doc, { deep: true }),
  mediaInfo(doc): MediaInfo | null {
    // Player header: .title-field (show) + .subtitle-field ("S1:E5 Title"). Not yet verified live 2026-12-19.
    const show = doc.querySelector('.title-field')?.textContent?.trim()
      || doc.title.replace(/\s*[|-]\s*Disney\+?\s*$/i, '').replace(/^Watch\s+/i, '').trim();
    if (!show || /^disney\+?$/i.test(show)) return null;
    const sub = doc.querySelector('.subtitle-field')?.textContent?.trim() ?? '';
    const m = sub.match(/S(\d+)\s*:?\s*E(\d+)\s*(.*)$/i);
    return {
      site: 'disney', url: doc.location?.href ?? doc.URL, showTitle: show,
      seasonNumber: m ? Number(m[1]) : undefined, episodeNumber: m ? Number(m[2]) : undefined,
      episodeTitle: m?.[3]?.trim() || undefined,
    };
  },
  attach: (video, store) => ({ ...domCaptionSource(DISNEY_CAPTION_SELECTORS, video, store, { deep: true }), contextComplete: false }),
  // Page CSS cannot reach into the player's shadow root; this covers the light-DOM renderer only.
  nativeCaptionCss: '.dss-subtitle-renderer-wrapper, .hive-subtitle-renderer-wrapper { opacity: 0 !important; }',
  capturesMedia: false,
};
