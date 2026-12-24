import browser from 'webextension-polyfill';
import { iphoneApp } from './iphoneApp';
import type { AiConfig } from './types';

export interface Settings {
  ankiUrl: string;                 // 'http://127.0.0.1:8765'
  deck: string | null;             // null until chosen
  noteType: 'Mannengo';
  jimakuKey: string;               // ''
  ai: AiConfig | null;             // null = AI off
  imageSearch: { enabled: boolean; provider: 'brave'; apiKey: string };
  pauseOnLookup: boolean;          // true
  resumeOnLeave: boolean;          // true: close popup + resume once the mouse leaves subtitle/popup
  scanModifier: 'None' | 'Shift' | 'Alt' | 'Control' | 'Meta';  // 'None' = plain hover
  popupPlacement: 'auto' | 'floating' | 'left' | 'right' | 'bottom'; // 'auto' = fits the screen's shape; 'floating' = next to the word
  subtitle: { fontSizePx: number; bottomPct: number }; // 32, 10
  furigana: 'off' | 'provided' | 'all'; // 'provided' = only readings the subtitles wrote in brackets; 'all' = ours too
  contextLines: number;            // 3
  sendCards: 'stack' | 'now';      // iPhone app only: wait for a tap on Send, or go to AnkiMobile for each card
  phoneLayout?: 1;                 // iPhone app only: saved since 'auto' became the default there
}

export const DEFAULT_SETTINGS: Settings = {
  ankiUrl: 'http://127.0.0.1:8765',
  deck: null,
  noteType: 'Mannengo',
  jimakuKey: '',
  ai: null,
  imageSearch: { enabled: false, provider: 'brave', apiKey: '' },
  pauseOnLookup: true,
  resumeOnLeave: true,
  scanModifier: 'None',
  popupPlacement: 'floating',
  subtitle: { fontSizePx: 32, bottomPct: 10 },
  furigana: 'provided',
  contextLines: 3,
  sendCards: 'stack',
};

/** A phone screen has no room for a popup next to the word. */
export const defaultSettings = (): Settings =>
  ({ ...structuredClone(DEFAULT_SETTINGS), ...(iphoneApp() && { popupPlacement: 'auto' as const, phoneLayout: 1 as const }) });

const KEY = 'settings';

function isPlain(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}
function merge<T>(base: T, over: unknown): T {
  if (!isPlain(base) || !isPlain(over)) return (over === undefined ? base : over) as T;
  const out: Record<string, unknown> = { ...base };
  for (const [k, v] of Object.entries(over)) {
    if (v === undefined) continue;
    out[k] = merge((base as Record<string, unknown>)[k], v);
  }
  return out as T;
}

/** Saved settings with everything missing filled in. */
export function completeSettings(saved: unknown): Settings {
  const s = merge(defaultSettings(), saved);
  // Every save writes all settings, so iPhones hold 'floating' from when it was the default, not as a choice.
  if (iphoneApp() && isPlain(saved) && !saved.phoneLayout && s.popupPlacement === 'floating') s.popupPlacement = 'auto';
  return s;
}

export async function loadSettings(): Promise<Settings> {
  const got = await browser.storage.local.get(KEY);
  return completeSettings(got[KEY]);
}

export async function saveSettings(patch: Partial<Settings>): Promise<Settings> {
  const next = merge(await loadSettings(), patch);
  await browser.storage.local.set({ [KEY]: next });
  return next;
}

export function onSettingsChanged(cb: (s: Settings) => void): () => void {
  const listener = (changes: Record<string, browser.Storage.StorageChange>, area: string) => {
    if (area === 'local' && changes[KEY]) cb(completeSettings(changes[KEY].newValue));
  };
  browser.storage.onChanged.addListener(listener);
  return () => browser.storage.onChanged.removeListener(listener);
}
