import browser from 'webextension-polyfill';
import { UserFacingError } from './types';
import type { Settings } from './settings';

// Export / import of the user's configuration, so it survives reinstalling or re-signing the
// extension (Safari can treat an unsigned rebuild as a new extension with empty storage).
// Includes API keys; excludes the subtitle cache and per-tab state.

const FORMAT = 'mannengo-backup';
const LEGACY_FORMAT = 'kotoba-mine-backup'; // exports made before the rename still import
const SHOW_PREFIX = 'km:show:';

export interface Backup { format: typeof FORMAT; version: 1; exportedAt: number; settings: Settings | null; shows: Record<string, unknown> }

export function makeBackup(all: Record<string, unknown>, now = Date.now()): Backup {
  const shows: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(all)) if (k.startsWith(SHOW_PREFIX)) shows[k] = v;
  return { format: FORMAT, version: 1, exportedAt: now, settings: (all.settings as Settings | undefined) ?? null, shows };
}

const isPlain = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

export function parseBackup(text: string): { settings: Partial<Settings>; shows: Record<string, unknown> } {
  const bad = () => new UserFacingError('This is not a Mannengo settings file', 'Choose a file made with "Export settings"');
  let data: unknown;
  try { data = JSON.parse(text); } catch { throw bad(); }
  if (!isPlain(data) || (data.format !== FORMAT && data.format !== LEGACY_FORMAT)) throw bad();
  const settings = isPlain(data.settings) ? (data.settings as Partial<Settings>) : {};
  const shows: Record<string, unknown> = {};
  if (isPlain(data.shows)) for (const [k, v] of Object.entries(data.shows)) if (k.startsWith(SHOW_PREFIX) && isPlain(v)) shows[k] = v;
  return { settings, shows };
}

export async function exportBackup(): Promise<string> {
  const all = (await browser.storage.local.get(null)) as Record<string, unknown>;
  return JSON.stringify(makeBackup(all), null, 2);
}

/** Restores settings (merged over defaults) and per-show memory. Returns how many shows. */
export async function importBackup(text: string, save: (p: Partial<Settings>) => Promise<unknown>): Promise<number> {
  const { settings, shows } = parseBackup(text);
  await save(settings);
  if (Object.keys(shows).length) await browser.storage.local.set(shows);
  return Object.keys(shows).length;
}
