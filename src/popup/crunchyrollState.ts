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
  media?: MediaInfo; // used by the popup for manual Jimaku search
}

export const crunchyrollKey = (tabId: number): string => `km:crunchyroll:${tabId}`;

// storage.session may be missing in some Safari versions; fall back to storage.local with the same key.
// Both sides must use these helpers so they agree on the area (listen to onChanged with stateChangeAreaName()).
type Area = Pick<browser.Storage.StorageArea, 'get' | 'set'>;
export function stateArea(): Area {
  const b = browser.storage as unknown as { session?: Area; local: Area };
  return b.session ?? b.local;
}
export function stateChangeAreaName(): 'session' | 'local' {
  return (browser.storage as unknown as { session?: unknown }).session ? 'session' : 'local';
}

export async function readCrunchyrollState(tabId: number): Promise<CrunchyrollState | undefined> {
  const k = crunchyrollKey(tabId);
  return (await stateArea().get(k))[k] as CrunchyrollState | undefined;
}
export async function writeCrunchyrollState(tabId: number, state: CrunchyrollState): Promise<void> {
  await stateArea().set({ [crunchyrollKey(tabId)]: state });
}
