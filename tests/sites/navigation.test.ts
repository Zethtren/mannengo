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

  it('resumeOnLeave: moving the mouse off subtitle/popup closes the popup and resumes', async () => {
    const video = document.querySelector('video')!;
    Object.defineProperty(video, 'currentTime', { value: 5, configurable: true, writable: true });
    let paused = false;
    Object.defineProperty(video, 'paused', { get: () => paused, configurable: true });
    video.pause = () => { paused = true; };
    video.play = async () => { paused = false; };
    ctrl = startSite(fakeAdapter([{ start: 4.5, end: 6, text: '猫が好き' }]), { loadSettings: async () => DEFAULT_SETTINGS, pollMs: 20 });
    await ctrl.ready;
    const cue = ctrl.store.at(5)!;
    const entry = { id: 1, headword: '猫', reading: 'ねこ', senses: [], definitionsJa: [], pitch: [1], common: true };
    ctrl.hit({ results: [{ matchedText: '猫', dictionaryForm: '猫', reasons: [], entries: [entry] }], rect: new DOMRect(0, 0, 10, 10), cue });
    expect(paused).toBe(true);
    const host = document.querySelector('kotoba-mine-root')!;
    host.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, composed: true }));
    await wait(400);
    expect(paused).toBe(true); // still over our UI
    document.body.dispatchEvent(new MouseEvent('mousemove', { bubbles: true }));
    await wait(100);
    expect(paused).toBe(true); // within the grace period
    await wait(300);
    expect(paused).toBe(false);
  });

  it('resumeOnLeave off: leaving does not resume', async () => {
    const video = document.querySelector('video')!;
    Object.defineProperty(video, 'currentTime', { value: 5, configurable: true, writable: true });
    let paused = false;
    Object.defineProperty(video, 'paused', { get: () => paused, configurable: true });
    video.pause = () => { paused = true; };
    video.play = async () => { paused = false; };
    ctrl = startSite(fakeAdapter([{ start: 4.5, end: 6, text: '猫が好き' }]), { loadSettings: async () => ({ ...DEFAULT_SETTINGS, resumeOnLeave: false }), pollMs: 20 });
    await ctrl.ready;
    const cue = ctrl.store.at(5)!;
    const entry = { id: 1, headword: '猫', reading: 'ねこ', senses: [], definitionsJa: [], pitch: [1], common: true };
    ctrl.hit({ results: [{ matchedText: '猫', dictionaryForm: '猫', reasons: [], entries: [entry] }], rect: new DOMRect(0, 0, 10, 10), cue });
    document.body.dispatchEvent(new MouseEvent('mousemove', { bubbles: true }));
    await wait(450);
    expect(paused).toBe(true);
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
    const ctx = [{ start: 7, end: 8, text: 'あ' }, { start: 9, end: 10, text: 'い' }, { start: 11, end: 12, text: 'う' }];
    expect(late[0][1]).toMatchObject({ noteId: 42, context: ctx, req: { entry, cue, context: ctx, contextComplete: true } });
  });

  it('DOM sites: navigation flushes a pending late context with what is known', async () => {
    const video = document.querySelector('video')!;
    Object.defineProperty(video, 'currentTime', { value: 5, configurable: true, writable: true });
    const adapter = { ...fakeAdapter([{ start: 4, end: 6, text: '猫だ' }, { start: 7, end: 8, text: 'あ' }]) };
    const attach = adapter.attach;
    adapter.attach = (v, s) => ({ ...attach(v, s), contextComplete: false });
    ctrl = startSite(adapter, { loadSettings: async () => DEFAULT_SETTINGS, pollMs: 20 });
    await ctrl.ready;
    const entry = { id: 1, headword: '猫', reading: 'ねこ', senses: [], definitionsJa: [], pitch: [], common: true };
    send.mockReset();
    send.mockImplementation((async (type: string) => (type === 'mine' ? { noteId: 5 } : 0)) as never);
    const handlers = ctrl.hit({ results: [{ matchedText: '猫', dictionaryForm: '猫', reasons: [], entries: [entry] }], rect: new DOMRect(0, 0, 1, 1), cue: ctrl.store.at(5)! })!;
    await handlers.onAdd(entry, '猫');
    expect(send.mock.calls.some((c) => c[0] === 'mine.context')).toBe(false);
    history.pushState({}, '', '/watch/2');
    window.dispatchEvent(new PopStateEvent('popstate'));
    const late = send.mock.calls.filter((c) => c[0] === 'mine.context');
    expect(late).toHaveLength(1);
    expect((late[0][1] as { context: Cue[] }).context.map((c) => c.text)).toEqual(['あ']);
  });

  it('DOM sites: teardown while mine is in flight still sends one completion with the captured context', async () => {
    const video = document.querySelector('video')!;
    Object.defineProperty(video, 'currentTime', { value: 5, configurable: true, writable: true });
    const adapter = { ...fakeAdapter([{ start: 4, end: 6, text: '猫だ' }, { start: 7, end: 8, text: 'あ' }]) };
    const attach = adapter.attach;
    adapter.attach = (v, s) => ({ ...attach(v, s), contextComplete: false });
    ctrl = startSite(adapter, { loadSettings: async () => DEFAULT_SETTINGS, pollMs: 20 });
    await ctrl.ready;
    const entry = { id: 1, headword: '猫', reading: 'ねこ', senses: [], definitionsJa: [], pitch: [], common: true };
    let resolveMine!: (v: unknown) => void;
    send.mockReset();
    send.mockImplementation(((type: string) => (type === 'mine' ? new Promise((r) => { resolveMine = r; }) : Promise.resolve(0))) as never);
    const handlers = ctrl.hit({ results: [{ matchedText: '猫', dictionaryForm: '猫', reasons: [], entries: [entry] }], rect: new DOMRect(0, 0, 1, 1), cue: ctrl.store.at(5)! })!;
    const adding = handlers.onAdd(entry, '猫');
    await wait(0);
    ctrl.dispose(); ctrl = null;
    resolveMine({ noteId: 8 });
    await adding;
    const late = send.mock.calls.filter((c) => c[0] === 'mine.context');
    expect(late).toHaveLength(1);
    expect(late[0][1]).toMatchObject({ noteId: 8, context: [{ start: 7, end: 8, text: 'あ' }], req: { contextComplete: true } });
  });

  it('passes the other entries of the clicked result as alternatives', async () => {
    const video = document.querySelector('video')!;
    Object.defineProperty(video, 'currentTime', { value: 5, configurable: true, writable: true });
    ctrl = startSite(fakeAdapter([{ start: 4, end: 6, text: '猫' }]), { loadSettings: async () => DEFAULT_SETTINGS, pollMs: 20 });
    await ctrl.ready;
    const e1 = { id: 1, headword: '猫', reading: 'ねこ', senses: [], definitionsJa: [], pitch: [], common: true };
    const e2 = { ...e1, id: 2, reading: 'ねこま' };
    send.mockReset();
    send.mockImplementation((async (type: string) => (type === 'mine' ? { noteId: 1 } : 0)) as never);
    const result = { matchedText: '猫', dictionaryForm: '猫', reasons: [], entries: [e1, e2] };
    const handlers = ctrl.hit({ results: [result], rect: new DOMRect(0, 0, 1, 1), cue: ctrl.store.at(5)! })!;
    await handlers.onAdd(e2, '猫', result);
    expect(send.mock.calls.find((c) => c[0] === 'mine')![1]).toMatchObject({ entry: e2, alternatives: [e1] });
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

  it('a dismissing click on the video does not resume (the site toggles playback itself)', async () => {
    const video = document.querySelector('video')!;
    Object.defineProperty(video, 'currentTime', { value: 5, configurable: true, writable: true });
    let paused = false;
    Object.defineProperty(video, 'paused', { get: () => paused, configurable: true });
    video.pause = () => { paused = true; };
    const play = vi.fn(async () => { paused = false; });
    video.play = play;
    video.getBoundingClientRect = () => new DOMRect(0, 0, 640, 360);
    ctrl = startSite(fakeAdapter([{ start: 4, end: 6, text: '猫' }]), { loadSettings: async () => DEFAULT_SETTINGS, pollMs: 20 });
    await ctrl.ready;
    const entry = { id: 1, headword: '猫', reading: 'ねこ', senses: [], definitionsJa: [], pitch: [], common: true };
    const open = () => ctrl!.hit({ results: [{ matchedText: '猫', dictionaryForm: '猫', reasons: [], entries: [entry] }], rect: new DOMRect(0, 0, 1, 1), cue: ctrl!.store.at(5)! });
    open();
    expect(paused).toBe(true);
    video.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, composed: true, clientX: 100, clientY: 100 }));
    expect(play).not.toHaveBeenCalled();
    paused = false; // the site's own click handler toggled it
    // A click elsewhere on the page (outside the player) still resumes.
    open();
    expect(paused).toBe(true);
    document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, composed: true, clientX: 900, clientY: 900 }));
    expect(play).toHaveBeenCalledTimes(1);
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

describe('startSite YouTube audio follow-up', () => {
  let ctrl: Awaited<ReturnType<typeof startSite>> | null = null;
  let buffered = 0;
  const clip = vi.fn((f: number, t: number, clamp = false) =>
    (buffered > 0 && (clamp || buffered >= t) ? { base64: `${f.toFixed(2)}-${Math.min(t, buffered).toFixed(2)}`, mime: 'audio/wav' as const } : undefined));
  const rec = { clip, get bufferedEnd() { return buffered; }, dispose() {} };
  let video: HTMLVideoElement;
  const cues: Cue[] = [
    { start: 1, end: 2, text: '一' }, { start: 4, end: 6, text: '猫だ' },
    { start: 7, end: 8, text: '二' }, { start: 9, end: 10, text: '三' }, { start: 11, end: 12, text: '四' },
  ];
  const entry = { id: 1, headword: '猫', reading: 'ねこ', senses: [], definitionsJa: [], pitch: [], common: true };

  beforeEach(async () => {
    history.replaceState({}, '', '/watch/1');
    document.body.innerHTML = '<video></video>';
    vi.stubGlobal('fetch', async () => new Response(''));
    video = document.querySelector('video')!;
    Object.defineProperty(video, 'currentTime', { value: 5, configurable: true, writable: true });
    buffered = 5;
    clip.mockClear();
    create.mockImplementation((async () => rec) as never);
    ctrl = startSite({ ...fakeAdapter(cues), id: 'youtube' as never, capturesMedia: true }, { loadSettings: async () => DEFAULT_SETTINGS, pollMs: 20 });
    await ctrl.ready;
    document.dispatchEvent(new Event('pointerdown', { bubbles: true })); // starts the recorder
    await wait(0);
    send.mockReset();
    send.mockImplementation((async (type: string) => (type === 'mine' ? { noteId: 3 } : 0)) as never);
  });
  afterEach(() => { ctrl?.dispose(); ctrl = null; vi.unstubAllGlobals(); create.mockImplementation(async () => null); });

  const add = async () => {
    const h = ctrl!.hit({ results: [{ matchedText: '猫', dictionaryForm: '猫', reasons: [], entries: [entry] }], rect: new DOMRect(0, 0, 1, 1), cue: ctrl!.store.at(5)! })!;
    await h.onAdd(entry, '猫');
  };
  const sent = (t: string) => send.mock.calls.filter((c) => c[0] === t).map((c) => c[1] as Record<string, any>);

  it('adds without audio while the cue is in the future, then attaches it once buffered', async () => {
    await add();
    const [m] = sent('mine');
    expect(m.audioPending).toBe(true);
    expect(m.audio).toBeUndefined();
    expect(m.contextAudio).toBeUndefined();
    buffered = 6.3; // sentence clip end (6 + 0.25) is captured, context (12) not yet
    video.dispatchEvent(new Event('timeupdate'));
    expect(sent('mine.context')).toHaveLength(0);
    buffered = 12.1; (video as any).currentTime = 12.1;
    video.dispatchEvent(new Event('timeupdate'));
    const late = sent('mine.context');
    expect(late).toHaveLength(1);
    expect(late[0].noteId).toBe(3);
    expect(late[0].req).toMatchObject({ audioPending: false, contextComplete: true, audio: { base64: '3.75-6.25' }, contextAudio: { base64: '1.00-12.00' } });
    video.dispatchEvent(new Event('timeupdate'));
    expect(sent('mine.context')).toHaveLength(1); // exactly one follow-up
  });

  it('sends the audio immediately when the cue is already buffered', async () => {
    buffered = 20;
    await add();
    const [m] = sent('mine');
    expect(m.audioPending).toBeUndefined();
    expect(m.audio.base64).toBe('3.75-6.25');
    expect(m.contextAudio.base64).toBe('1.00-12.00');
    expect(sent('mine.context')).toHaveLength(0);
  });

  it('same-video navigation while mine is in flight completes at once with pre-cut audio, no watcher', async () => {
    let resolveMine!: (v: unknown) => void;
    send.mockImplementation(((type: string) => (type === 'mine' ? new Promise((r) => { resolveMine = r; }) : Promise.resolve(0))) as never);
    const h = ctrl!.hit({ results: [{ matchedText: '猫', dictionaryForm: '猫', reasons: [], entries: [entry] }], rect: new DOMRect(0, 0, 1, 1), cue: ctrl!.store.at(5)! })!;
    const adding = h.onAdd(entry, '猫');
    await wait(0);
    history.pushState({}, '', '/watch/2'); // same <video> element is kept: reattach
    window.dispatchEvent(new PopStateEvent('popstate'));
    buffered = 0; // recorder dropped: its ring is gone
    resolveMine({ noteId: 4 });
    await adding;
    let late = sent('mine.context');
    expect(late).toHaveLength(1);
    expect(late[0].req).toMatchObject({ audioPending: false, audio: { base64: '3.75-5.00' }, contextAudio: { base64: '1.00-5.00' } });
    buffered = 30; (video as any).currentTime = 30;
    video.dispatchEvent(new Event('timeupdate'));
    ctrl!.store.set(cues);
    late = sent('mine.context');
    expect(late).toHaveLength(1);
  });

  it('flushes with whatever is buffered on navigation', async () => {
    await add();
    buffered = 8;
    history.pushState({}, '', '/watch/2');
    window.dispatchEvent(new PopStateEvent('popstate'));
    const late = sent('mine.context');
    expect(late).toHaveLength(1);
    expect(late[0].req.audio.base64).toBe('3.75-6.25');
    expect(late[0].req.contextAudio.base64).toBe('1.00-8.00');
  });
});
