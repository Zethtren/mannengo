import browser from 'webextension-polyfill';
import type { JimakuFile, MediaInfo } from '../shared/types';

/**
 * Contract between the toolbar popup and the Crunchyroll content script.
 * Stored under `km:crunchyroll:<tabId>`. The content script writes files/media/status;
 * the popup writes selectedIndex/offset/files (manual search); each reacts via storage.onChanged.
 */
export interface CrunchyrollState {
  files: JimakuFile[];
  selectedIndex: number;
  offset: number; // seconds, positive = subtitles later
  status: 'loading' | 'ready' | 'none' | 'error';
  error?: string;
  episode?: number; // chosen in the popup for this video; otherwise media.episodeNumber
  media?: MediaInfo; // used by the popup for manual Jimaku search
}

export const crunchyrollKey = (tabId: number): string => `km:crunchyroll:${tabId}`;

// Always storage.local: storage.session is not reliably visible to content scripts in Safari,
// so the popup and content script could end up in different areas. The background removes the
// key when the tab closes. Both sides must use these helpers (onChanged area: STATE_AREA).
type Area = Pick<browser.Storage.StorageArea, 'get' | 'set'>;
export const STATE_AREA = 'local' as const;
export function stateArea(): Area {
  return browser.storage.local;
}

export async function readCrunchyrollState(tabId: number): Promise<CrunchyrollState | undefined> {
  const k = crunchyrollKey(tabId);
  return (await stateArea().get(k))[k] as CrunchyrollState | undefined;
}
export async function writeCrunchyrollState(tabId: number, state: CrunchyrollState): Promise<void> {
  await stateArea().set({ [crunchyrollKey(tabId)]: state });
}
