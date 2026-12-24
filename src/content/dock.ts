import type { Settings } from '../shared/settings';

export type Placement = Settings['popupPlacement'];
interface Box { left: number; top: number; width: number; height: number }

const SIDE = { min: 240, share: 0.34, max: 380 }; // of the window's width
const BELOW = 0.4; // of the window's height
const AUTO = { minBelow: 0.3, minCorner: 0.45, gap: 6 }; // shares of the window's (corner: the video's) height; pixels

/** The panel's size as CSS, for a player that makes room for it (the iPhone app's Fill). */
export function reserveCss(placement: Placement): string {
  if (placement === 'floating' || placement === 'auto') return '0px';
  return placement === 'bottom' ? `${BELOW * 100}vh` : `clamp(${SIDE.min}px, ${SIDE.share * 100}vw, ${SIDE.max}px)`;
}

/**
 * Where a docked lookup panel goes, relative to the video's top left corner. Free space beside the
 * video is used first; without any, side panels lie over the video's edge. Null = float at the word:
 * chosen, or no room below (a panel over the bottom would cover the subtitles).
 * `room`: the iPhone app's full screen, upright, keeps everything below the video free for the subtitles, then
 * the panel, then its own buttons (`bar`, in pixels).
 * 'auto' is below the video in an upright window, and in a wide one the top right corner, down to the subtitles.
 */
export function dock(placement: Placement, video: Box, screen: { width: number; height: number }, subtitlesTop = video.top + video.height,
  room?: { subtitlesBottom: number; bar: number }): Box | null {
  if (placement === 'floating') return null;
  if (room) {
    const top = Math.max(video.height, room.subtitlesBottom - video.top);
    return { left: 0 - video.left, top, width: screen.width, height: screen.height - video.top - top - room.bar };
  }
  const slack = 1; // layouts land on fractions of a pixel
  const width = Math.min(SIDE.max, Math.max(SIDE.min, screen.width * SIDE.share));
  if (placement === 'auto') {
    if (screen.height > screen.width) {
      const height = screen.height - (video.top + video.height);
      return height >= screen.height * AUTO.minBelow ? { left: 0 - video.left, top: video.height, width: screen.width, height } : null;
    }
    const height = Math.max(subtitlesTop - video.top - AUTO.gap, video.height * AUTO.minCorner);
    return { left: video.width - width, top: 0, width, height };
  }
  if (placement === 'bottom') {
    const height = screen.height * BELOW;
    const fits = screen.height - (video.top + video.height) >= height - slack;
    return fits ? { left: 0, top: video.height, width: video.width, height } : null;
  }
  const outside = placement === 'left' ? video.left >= width - slack : screen.width - (video.left + video.width) >= width - slack;
  const left = placement === 'left' ? (outside ? -width : 0) : video.width - (outside ? 0 : width);
  return { left, top: 0, width, height: video.height };
}
