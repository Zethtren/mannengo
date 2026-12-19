import { describe, it, expect, vi, beforeEach } from 'vitest';

const store = new Map<string, unknown>();
vi.mock('webextension-polyfill', () => ({
  default: {
    storage: {
      local: {
        get: async (k: string) => (store.has(k) ? { [k]: structuredClone(store.get(k)) } : {}),
        set: async (o: Record<string, unknown>) => { for (const [k, v] of Object.entries(o)) store.set(k, structuredClone(v)); },
      },
      onChanged: { addListener: () => {}, removeListener: () => {} },
    },
  },
}));

import { loadSettings, saveSettings, DEFAULT_SETTINGS } from '../../src/shared/settings';

describe('settings', () => {
  beforeEach(() => store.clear());
  it('defaults on empty storage', async () => { expect(await loadSettings()).toEqual(DEFAULT_SETTINGS); });
  it('deep-merges stored over defaults', async () => {
    store.set('settings', { subtitle: { fontSizePx: 40 } });
    expect((await loadSettings()).subtitle).toEqual({ fontSizePx: 40, bottomPct: 10 });
  });
  it('saves and reloads', async () => {
    await saveSettings({ deck: 'Mining' });
    expect((await loadSettings()).deck).toBe('Mining');
  });
});
