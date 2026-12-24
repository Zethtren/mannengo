import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

vi.mock('webextension-polyfill', () => ({
  default: { runtime: { getURL: (p: string) => p }, storage: { onChanged: { addListener() {}, removeListener() {} } } },
}));
vi.mock('../../src/shared/messaging', () => ({ send: async () => undefined }));
const create = vi.hoisted(() => vi.fn(async (_v: unknown) => null));
vi.mock('../../src/media/audioRecorder', () => ({ AudioRecorder: { create: (v: unknown) => create(v) } }));

import { startSite } from '../../src/content/app';
import { watchPointerLeave } from '../../src/content/leaveWatcher';
import type { SiteAdapter } from '../../src/sites/adapter';
import { completeSettings, DEFAULT_SETTINGS, defaultSettings } from '../../src/shared/settings';

const adapter: SiteAdapter = {
  id: 'youtube', matches: () => true, findVideo: (d) => d.querySelector('video'), mediaInfo: () => null,
  attach: () => ({ dispose() {}, contextComplete: true }), nativeCaptionCss: '', capturesMedia: true,
};
const inExtensionWith = (permissions: string[]) => vi.stubGlobal('browser', { runtime: { getManifest: () => ({ permissions }) } });

describe('audio recording', () => {
  beforeEach(() => { create.mockClear(); document.body.innerHTML = '<video></video>'; vi.stubGlobal('fetch', async () => new Response('')); });
  afterEach(() => vi.unstubAllGlobals());
  const tapThePage = async () => {
    const ctrl = startSite(adapter, { loadSettings: async () => DEFAULT_SETTINGS });
    await ctrl.ready;
    document.dispatchEvent(new Event('pointerdown'));
    ctrl.dispose();
  };

  it('starts on a gesture on the Mac', async () => {
    inExtensionWith(['storage']);
    await tapThePage();
    expect(create).toHaveBeenCalledTimes(1);
  });

  it('never starts in the iPhone app, where iOS only gives silence', async () => {
    inExtensionWith(['nativeMessaging']);
    await tapThePage();
    expect(create).not.toHaveBeenCalled();
  });
});

describe('watchPointerLeave with a finger', () => {
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

  it('lifting it is not leaving; a tap elsewhere is', () => {
    vi.useFakeTimers();
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: q === '(pointer: coarse)' }));
    document.body.innerHTML = '<div id="host"></div><p></p>';
    const onLeave = vi.fn();
    watchPointerLeave(document, document.querySelector('#host')!, 250, onLeave);
    document.querySelector('#host')!.dispatchEvent(new MouseEvent('mouseout', { bubbles: true, relatedTarget: null }));
    vi.advanceTimersByTime(1000);
    expect(onLeave).not.toHaveBeenCalled();
    document.querySelector('p')!.dispatchEvent(new MouseEvent('mousemove', { bubbles: true }));
    vi.advanceTimersByTime(250);
    expect(onLeave).toHaveBeenCalledTimes(1);
  });
});

describe('default settings', () => {
  afterEach(() => vi.unstubAllGlobals());
  it('place lookups automatically on the iPhone, and next to the word on the Mac', () => {
    inExtensionWith(['storage']);
    expect(defaultSettings().popupPlacement).toBe('floating');
    inExtensionWith(['nativeMessaging']);
    expect(defaultSettings().popupPlacement).toBe('auto');
  });

  it('move an iPhone that saved the old default over once; a later choice of floating stays', () => {
    const old = { ...DEFAULT_SETTINGS, deck: 'Mining' };
    inExtensionWith(['storage']);
    expect(completeSettings(old)).toMatchObject({ popupPlacement: 'floating', deck: 'Mining' });
    inExtensionWith(['nativeMessaging']);
    const moved = completeSettings(old);
    expect(moved).toMatchObject({ popupPlacement: 'auto', deck: 'Mining' });
    expect(completeSettings({ ...old, popupPlacement: 'left' }).popupPlacement).toBe('left');
    expect(completeSettings({ ...moved, popupPlacement: 'floating' }).popupPlacement).toBe('floating');
  });
});
