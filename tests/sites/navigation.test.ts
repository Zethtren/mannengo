import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

vi.mock('webextension-polyfill', () => ({
  default: {
    runtime: { getURL: (p: string) => p },
    storage: { onChanged: { addListener() {}, removeListener() {} } },
  },
}));
const send = vi.fn(async (_t: string, _p?: unknown) => undefined as unknown);
vi.mock('../../src/shared/messaging', () => ({ send: (t: string, p: unknown) => send(t, p) }));
const create = vi.hoisted(() => vi.fn(async (_v: unknown) => null));
vi.mock('../../src/media/audioRecorder', () => ({ AudioRecorder: { create: (v: unknown) => create(v) } }));

import { watchNavigation, type SiteAdapter } from '../../src/sites/adapter';
import { startSite } from '../../src/content/app';
import { DEFAULT_SETTINGS } from '../../src/shared/settings';
import type { Cue } from '../../src/shared/types';

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

function fakeAdapter(firstCues: Cue[]): SiteAdapter & { attaches: number } {
  const a = {
    id: 'netflix' as const,
    attaches: 0,
    matches: () => true,
    findVideo: (d: Document) => d.querySelector('video'),
    mediaInfo: () => ({ site: 'netflix' as const, url: location.href, showTitle: 'Show' }),
    attach(_v: HTMLVideoElement, store: { set(c: Cue[]): void }) {
      // Only the first episode has cues; the next one's subtitles never arrive in this test.
      if (a.attaches++ === 0) store.set(firstCues);
      return { dispose() {}, contextComplete: true };
    },
    nativeCaptionCss: '.native-captions { opacity: 0 !important; }',
    capturesMedia: false,
  };
  return a;
}

describe('watchNavigation', () => {
  beforeEach(() => history.replaceState({}, '', '/watch/1'));

  it('fires on URL change (poll) and on popstate', async () => {
    const cb = vi.fn();
    const stop = watchNavigation(fakeAdapter([]), cb, { intervalMs: 20 });
    await wait(50);
    expect(cb).not.toHaveBeenCalled();
    history.pushState({}, '', '/watch/2');
    await wait(50);
    expect(cb).toHaveBeenCalledTimes(1);
    expect(cb.mock.calls[0][0]).toMatchObject({ url: expect.stringContaining('/watch/2') });
    expect(cb.mock.calls[0][1]).toBe('url');

    history.pushState({}, '', '/watch/3');
    window.dispatchEvent(new PopStateEvent('popstate'));
    expect(cb).toHaveBeenCalledTimes(2);
    stop();
    history.pushState({}, '', '/watch/4');
    await wait(50);
    expect(cb).toHaveBeenCalledTimes(2);
  });
});

describe('startSite (content wiring)', () => {
  let ctrl: Awaited<ReturnType<typeof startSite>> | null = null;
  beforeEach(() => {
    history.replaceState({}, '', '/watch/1');
    document.head.innerHTML = '';
    document.body.innerHTML = '<video></video>';
    vi.stubGlobal('fetch', async () => new Response(''));
  });
  afterEach(() => { ctrl?.dispose(); ctrl = null; vi.unstubAllGlobals(); });

  it('shows the current cue, then resets cues and overlay on SPA navigation', async () => {
    const video = document.querySelector('video')!;
    Object.defineProperty(video, 'currentTime', { value: 5, configurable: true, writable: true });
    const adapter = fakeAdapter([{ start: 0, end: 100, text: '前の話' }]);
    ctrl = startSite(adapter, { loadSettings: async () => DEFAULT_SETTINGS, pollMs: 20 });
    await ctrl.ready;

    expect(ctrl.store.at(5)?.text).toBe('前の話');
    video.dispatchEvent(new Event('timeupdate'));
    expect(ctrl.overlay()?.cue?.text).toBe('前の話');
    const style = () => document.head.querySelector('style[data-kotoba-mine]');
    expect(style()?.textContent).toContain('.native-captions');

    history.pushState({}, '', '/watch/2');
    window.dispatchEvent(new PopStateEvent('popstate'));
    await wait(30);

    expect(ctrl.store.at(5)).toBeNull();
    expect(style()).toBeNull(); // no cues: the site's own captions are back
    video.dispatchEvent(new Event('timeupdate'));
    expect(ctrl.overlay()?.cue ?? null).toBeNull();
    expect(adapter.attaches).toBe(2);
    expect(ctrl.media()?.url).toContain('/watch/2');

    ctrl.dispose();
    expect(style()).toBeNull();
    expect(document.querySelector('kotoba-mine-root')).toBeNull();
    ctrl = null;
  });

  it('pauses on lookup, resumes on popup close, and sends a MineRequest with context on Add', async () => {
    const video = document.querySelector('video')!;
    Object.defineProperty(video, 'currentTime', { value: 5, configurable: true, writable: true });
    let paused = false;
    Object.defineProperty(video, 'paused', { get: () => paused, configurable: true });
    video.pause = () => { paused = true; };
    video.play = async () => { paused = false; };
    const cues: Cue[] = [
      { start: 1, end: 2, text: '一' }, { start: 3, end: 4, text: '二' },
      { start: 4.5, end: 6, text: '猫が好き' }, { start: 7, end: 8, text: '四' },
    ];
    ctrl = startSite(fakeAdapter(cues), { loadSettings: async () => DEFAULT_SETTINGS, pollMs: 20 });
    await ctrl.ready;
    const cue = ctrl.store.at(5)!;
    const entry = { id: 1, headword: '猫', reading: 'ねこ', senses: [], definitionsJa: [], pitch: [1], common: true };
    send.mockImplementation((async (type: string) => (type === 'mine' ? { noteId: 9 } : 0)) as never);

    const handlers = ctrl.hit({ results: [{ matchedText: '猫', dictionaryForm: '猫', reasons: [], entries: [entry] }], rect: new DOMRect(0, 0, 10, 10), cue })!;
    expect(paused).toBe(true);
    await handlers.onAdd(entry, '猫');
    const req = send.mock.calls.find((c) => (c as unknown[])[0] === 'mine')![1 as never] as Record<string, unknown>;
    expect(req).toMatchObject({ entry, matchedText: '猫', cue, contextComplete: true, media: { showTitle: 'Show' } });
    expect((req.context as Cue[]).map((c) => c.text)).toEqual(['一', '二', '四']);
    expect(req.screenshot).toBeUndefined();

    ctrl.closePopup();
    expect(paused).toBe(false);
  });

  it('DOM sites: sends mine.context once 3 later cues have arrived', async () => {
    const video = document.querySelector('video')!;
    Object.defineProperty(video, 'currentTime', { value: 5, configurable: true, writable: true });
    const adapter = { ...fakeAdapter([{ start: 4, end: 6, text: '猫だ' }]) };
    const attach = adapter.attach;
    adapter.attach = (v, s) => ({ ...attach(v, s), contextComplete: false });
    ctrl = startSite(adapter, { loadSettings: async () => DEFAULT_SETTINGS, pollMs: 20 });
    await ctrl.ready;
    const cue = ctrl.store.at(5)!;
    const entry = { id: 1, headword: '猫', reading: 'ねこ', senses: [], definitionsJa: [], pitch: [], common: true };
    send.mockReset();
    send.mockImplementation((async (type: string) => (type === 'mine' ? { noteId: 42 } : 0)) as never);
    const handlers = ctrl.hit({ results: [{ matchedText: '猫', dictionaryForm: '猫', reasons: [], entries: [entry] }], rect: new DOMRect(0, 0, 1, 1), cue })!;
    await handlers.onAdd(entry, '猫');
    expect(send.mock.calls.find((c) => c[0] === 'mine')![1]).toMatchObject({ contextComplete: false });

    ctrl.store.push({ start: 7, end: 8, text: 'あ' });
    ctrl.store.push({ start: 9, end: 10, text: 'い' });
    expect(send.mock.calls.some((c) => c[0] === 'mine.context')).toBe(false);
    ctrl.store.push({ start: 11, end: 12, text: 'う' });
    const late = send.mock.calls.filter((c) => c[0] === 'mine.context');
    expect(late).toHaveLength(1);
    expect(late[0][1]).toEqual({ noteId: 42, context: [{ start: 7, end: 8, text: 'あ' }, { start: 9, end: 10, text: 'い' }, { start: 11, end: 12, text: 'う' }] });
  });

  it('hides native captions only while the store has cues', async () => {
    const adapter = fakeAdapter([]);
    ctrl = startSite(adapter, { loadSettings: async () => DEFAULT_SETTINGS, pollMs: 20 });
    await ctrl.ready;
    const style = () => document.head.querySelector('style[data-kotoba-mine]');
    expect(style()).toBeNull();
    ctrl.store.set([{ start: 0, end: 1, text: '字幕' }]);
    expect(style()).not.toBeNull();
    history.pushState({}, '', '/watch/9');
    window.dispatchEvent(new PopStateEvent('popstate'));
    expect(style()).toBeNull();
  });

  it('starts the audio recorder on any page gesture before the first lookup', async () => {
    create.mockClear();
    const adapter = { ...fakeAdapter([]), capturesMedia: true };
    ctrl = startSite(adapter, { loadSettings: async () => DEFAULT_SETTINGS, pollMs: 20 });
    await ctrl.ready;
    expect(create).not.toHaveBeenCalled();
    document.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    expect(create).toHaveBeenCalledTimes(1);
    expect(create.mock.calls[0][0]).toBe(document.querySelector('video'));
  });

  it("a user's own play clears the pause-on-lookup memo", async () => {
    const video = document.querySelector('video')!;
    Object.defineProperty(video, 'currentTime', { value: 5, configurable: true, writable: true });
    let paused = false;
    Object.defineProperty(video, 'paused', { get: () => paused, configurable: true });
    video.pause = () => { paused = true; };
    const play = vi.fn(async () => { paused = false; });
    video.play = play;
    ctrl = startSite(fakeAdapter([{ start: 4, end: 6, text: '猫' }]), { loadSettings: async () => DEFAULT_SETTINGS, pollMs: 20 });
    await ctrl.ready;
    const entry = { id: 1, headword: '猫', reading: 'ねこ', senses: [], definitionsJa: [], pitch: [], common: true };
    ctrl.hit({ results: [{ matchedText: '猫', dictionaryForm: '猫', reasons: [], entries: [entry] }], rect: new DOMRect(0, 0, 1, 1), cue: ctrl.store.at(5)! });
    expect(paused).toBe(true);
    paused = false;
    video.dispatchEvent(new Event('play')); // user resumed, then pauses again themselves
    paused = true;
    ctrl.closePopup();
    expect(play).not.toHaveBeenCalled();
  });
});
