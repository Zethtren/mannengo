import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { Settings } from '../../src/shared/settings';
import { DEFAULT_SETTINGS } from '../../src/shared/settings';

const permissions = vi.hoisted(() => ({ contains: undefined as undefined | ((p: unknown) => Promise<boolean>) }));
vi.mock('webextension-polyfill', () => ({ default: { storage: { local: {}, onChanged: {} }, permissions } }));
const send = vi.fn();
const saveSettings = vi.fn(async (p: Partial<Settings>) => ({ ...DEFAULT_SETTINGS, ...p }));
let current: Settings = structuredClone(DEFAULT_SETTINGS);
vi.mock('../../src/shared/messaging', () => ({ send: (...a: unknown[]) => send(...a) }));
vi.mock('../../src/shared/settings', async (orig) => ({
  ...(await orig<typeof import('../../src/shared/settings')>()),
  loadSettings: async () => structuredClone(current),
  saveSettings: (p: Partial<Settings>) => saveSettings(p),
}));

const saved = vi.hoisted(() => ({ summary: { shows: 2, files: 5, bytes: 300_000 }, cleared: 0 }));
vi.mock('../../src/jimaku/cache', () => ({
  savedSummary: async () => ({ ...saved.summary }),
  clearSaved: async () => { saved.cleared++; saved.summary = { shows: 0, files: 0, bytes: 0 }; },
}));

import { ADAPTERS } from '../../src/ai/adapters';
import { initOptions } from '../../src/options';

const flush = () => new Promise((r) => setTimeout(r, 0));
async function mount() {
  document.body.innerHTML = '<div id="app"></div>';
  const root = document.getElementById('app')!;
  await initOptions(root);
  await flush();
  return root;
}
function change(el: HTMLElement, value?: string) {
  if (value !== undefined) (el as HTMLInputElement).value = value;
  el.dispatchEvent(new Event('change', { bubbles: true }));
}

describe('options page', () => {
  beforeEach(() => {
    send.mockReset(); saveSettings.mockClear();
    current = structuredClone(DEFAULT_SETTINGS);
    send.mockImplementation(async (t: string) => (t === 'anki.decks' ? ['Default', 'Mining'] : { ok: true, version: 6 }));
  });

  it('switching provider to anthropic fills the model and hides the audio override', async () => {
    current.ai = { provider: 'openai-compatible', baseUrl: 'http://x', apiKey: 'k', model: 'm', audioOverride: true };
    const root = await mount();
    const audio = root.querySelector<HTMLElement>('#ai-audio-row')!;
    expect(audio.hidden).toBe(false);
    change(root.querySelector('#ai-provider')!, 'anthropic');
    await flush();
    expect(root.querySelector<HTMLInputElement>('#ai-model')!.value).toBe(ADAPTERS.anthropic.defaultModel);
    expect(root.querySelector<HTMLInputElement>('#ai-baseurl')!.value).toBe(ADAPTERS.anthropic.defaultBaseUrl);
    expect(audio.hidden).toBe(true);
    expect(saveSettings).toHaveBeenLastCalledWith({ ai: expect.objectContaining({ provider: 'anthropic', model: ADAPTERS.anthropic.defaultModel }) });
  });

  it('credits the dictionaries and links the licence files that ship with the app', async () => {
    const root = await mount();
    expect(root.querySelector('#credits')!.textContent).toContain('Electronic Dictionary Research and Development Group');
    const hrefs = [...root.querySelectorAll('a')].map((a) => a.getAttribute('href'));
    expect(hrefs).toEqual(expect.arrayContaining(['../LICENSE', '../NOTICE.md', 'https://www.edrdg.org/edrdg/licence.html']));
  });

  it('saves the furigana choice', async () => {
    const root = await mount();
    const sel = root.querySelector<HTMLSelectElement>('#furigana')!;
    expect([sel.value, [...sel.options].map((o) => o.value)]).toEqual(['provided', ['off', 'provided', 'all']]);
    change(sel, 'all');
    expect(saveSettings).toHaveBeenLastCalledWith({ furigana: 'all' });
  });

  it('saves the lookup panel position', async () => {
    const root = await mount();
    const sel = root.querySelector<HTMLSelectElement>('#popup-placement')!;
    change(sel, 'right');
    expect(saveSettings).toHaveBeenLastCalledWith({ popupPlacement: 'right' });
  });

  it('AI off saves ai null', async () => {
    current.ai = { provider: 'openai', baseUrl: 'u', apiKey: 'k', model: 'm' };
    const root = await mount();
    change(root.querySelector('#ai-provider')!, 'off');
    await flush();
    expect(saveSettings).toHaveBeenLastCalledWith({ ai: null });
  });

  it('populates decks and saves the selected one', async () => {
    const root = await mount();
    const sel = root.querySelector<HTMLSelectElement>('#anki-deck')!;
    expect([...sel.options].filter((o) => o.value).map((o) => o.value)).toEqual(['Default', 'Mining']);
    change(sel, 'Mining');
    await flush();
    expect(saveSettings).toHaveBeenCalledWith({ deck: 'Mining' });
  });

  it('renders the fix text when Anki is unreachable', async () => {
    send.mockImplementation(async (t: string) => (t === 'anki.status'
      ? { ok: false, error: 'no', fix: 'add to webCorsOriginList' } : []));
    const root = await mount();
    expect(root.querySelector('#anki-status')!.textContent).toContain('webCorsOriginList');
  });

  it('test connection shows ok and audio', async () => {
    current.ai = { provider: 'openai', baseUrl: 'u', apiKey: 'k', model: 'm' };
    send.mockImplementation(async (t: string) => (t === 'ai.test' ? { ok: true, supportsAudio: true } : t === 'anki.decks' ? [] : { ok: true }));
    const root = await mount();
    root.querySelector<HTMLButtonElement>('#ai-test')!.click();
    await flush();
    expect(root.querySelector('#ai-result')!.textContent).toMatch(/ok.*audio: yes/);
  });

  it('warns when Safari has not granted access to every website', async () => {
    permissions.contains = vi.fn(async () => false);
    let root = await mount();
    expect(permissions.contains).toHaveBeenCalledWith({ origins: ['<all_urls>'] });
    expect(root.querySelector('#host-permission-warning')?.textContent).toContain('Safari → Settings → Extensions → Mannengo');
    permissions.contains = vi.fn(async () => true);
    root = await mount();
    expect(root.querySelector('#host-permission-warning')).toBeNull();
    permissions.contains = undefined; // API missing: no banner, no crash
    root = await mount();
    expect(root.querySelector('#host-permission-warning')).toBeNull();
  });

  it('shows the extension origin for webCorsOriginList', async () => {
    const root = await mount();
    expect(root.querySelector('#ext-origin')!.textContent).toBe(location.origin);
  });

  it('shows saved subtitle counts and clears them', async () => {
    saved.summary = { shows: 2, files: 5, bytes: 300_000 }; saved.cleared = 0;
    const root = await mount();
    expect(root.querySelector('#saved-summary')!.textContent).toBe('2 shows remembered · 5 subtitle files saved (0.3 MB)');
    root.querySelector<HTMLButtonElement>('#clear-saved')!.click();
    await flush(); await flush();
    expect(saved.cleared).toBe(1);
    expect(root.querySelector('#saved-summary')!.textContent).toBe('Nothing saved');
    expect(root.querySelector<HTMLButtonElement>('#clear-saved')!.disabled).toBe(true);
  });
});

describe('options page: backup', () => {
  it('imports a backup file, saves its settings and re-renders with them', async () => {
    current = structuredClone(DEFAULT_SETTINGS);
    const root = await mount();
    const backup = { format: 'mannengo-backup', version: 1, exportedAt: 1, settings: { ...DEFAULT_SETTINGS, jimakuKey: 'restored-key' }, shows: {} };
    saveSettings.mockImplementationOnce(async (p) => { current = { ...current, ...p } as Settings; return current; });
    const file = root.querySelector('#backup-import') as HTMLInputElement;
    Object.defineProperty(file, 'files', { value: [{ text: async () => JSON.stringify(backup) }], configurable: true });
    change(file);
    await new Promise((r) => setTimeout(r, 20));
    expect(saveSettings).toHaveBeenCalledWith(expect.objectContaining({ jimakuKey: 'restored-key' }));
    expect((root.querySelector('#backup-result') as HTMLElement).textContent).toMatch(/restored/);
  });

  it('reports a wrong file without changing settings', async () => {
    const root = await mount();
    saveSettings.mockClear();
    const file = root.querySelector('#backup-import') as HTMLInputElement;
    Object.defineProperty(file, 'files', { value: [{ text: async () => '{"nope":1}' }], configurable: true });
    change(file);
    await new Promise((r) => setTimeout(r, 20));
    expect(saveSettings).not.toHaveBeenCalled();
    expect((root.querySelector('#backup-result') as HTMLElement).textContent).toMatch(/not a Mannengo settings file/);
  });

  it('shows the AnkiConnect address on the Mac, but not in the iPhone app, which talks to AnkiMobile', async () => {
    expect((await mount()).querySelector('#ext-origin')).not.toBeNull();
    vi.stubGlobal('browser', { runtime: { getManifest: () => ({ permissions: ['nativeMessaging'] }) } });
    try {
      const root = await mount();
      expect(root.querySelector('#ext-origin')).toBeNull();
      expect(root.textContent).toContain('Get decks');
    } finally { vi.unstubAllGlobals(); }
  });

  it('in the iPhone app, gets the decks from AnkiMobile and offers the card type while it is missing', async () => {
    let decks: string[] = [], types: string[] = [], imported = '', handedOver = false;
    const native = vi.fn(async (_app: string, m: { action: string }) => {
      if (m.action === 'getDecks') { decks = ['Mining']; types = [imported]; return { result: null, error: null }; }
      if (m.action === 'installCardType') { imported = 'Mannengo'; return { result: handedOver, error: null }; }
      if (m.action === 'modelNames') return { result: types, error: null };
      return decks.length ? { result: decks, error: null } : { result: null, error: 'No decks yet.' };
    });
    vi.stubGlobal('browser', { runtime: { getManifest: () => ({ permissions: ['nativeMessaging'] }), sendNativeMessage: native } });
    try {
      const root = await mount();
      const pill = root.querySelector('#anki-status')!, install = root.querySelector<HTMLButtonElement>('#anki-card-type')!;
      const get = root.querySelector<HTMLButtonElement>('#anki-refresh')!;
      expect(pill.textContent).toContain('No decks yet.');
      expect(install.hidden).toBe(true); // unknown until AnkiMobile has answered once
      get.click(); await flush(); await flush();
      expect([...root.querySelectorAll('#anki-deck option')].map((o) => o.textContent)).toContain('Mining');
      expect(pill.className).toContain('bad');
      expect(install.hidden).toBe(false);
      install.click(); await flush(); await flush(); // the share sheet was closed again
      expect(install.hidden).toBe(false);
      handedOver = true;
      install.click(); await flush(); await flush(); // back from AnkiMobile: checks by itself
      expect(install.hidden).toBe(true);
      expect(pill.textContent).toBe('Ready');
      expect(send).not.toHaveBeenCalledWith('anki.status', expect.anything());
    } finally { vi.unstubAllGlobals(); }
  });

  it('lets the iPhone app stack cards or send each one; the Mac has no such choice', async () => {
    expect((await mount()).querySelector('#send-cards')).toBeNull();
    vi.stubGlobal('browser', { runtime: { getManifest: () => ({ permissions: ['nativeMessaging'] }), sendNativeMessage: async () => ({ result: [], error: null }) } });
    try {
      const choice = (await mount()).querySelector<HTMLSelectElement>('#send-cards')!;
      expect(choice.value).toBe('stack');
      change(choice, 'now');
      expect(saveSettings).toHaveBeenLastCalledWith({ sendCards: 'now' });
    } finally { vi.unstubAllGlobals(); }
  });
});
