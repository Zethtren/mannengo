// Content-script wiring: pick the site adapter, wait for the main <video>, mount the overlay,
// feed cues, scan, look up, mine. Runs only in the frame that owns the video.
import { AudioRecorder } from '../media/audioRecorder';
import { captureFrame } from '../media/screenshot';
import { send } from '../shared/messaging';
import { DEFAULT_SETTINGS, loadSettings as loadStoredSettings, onSettingsChanged, type Settings } from '../shared/settings';
import type { Cue, DictEntry, LookupResult, MediaInfo, MineRequest } from '../shared/types';
import { pickAdapter, watchNavigation, type Attachment, type NavigationReason, type SiteAdapter } from '../sites/adapter';
import { broadcastNavigation, onTopNavigation, requestTopMediaInfo, serveMediaInfo } from '../sites/frames';
import { injectYoutubeMainWorld } from '../sites/youtube';
import { CueStore } from '../subtitles/cueStore';
import { mountRoot, type Mounted } from './mount';
import { Overlay } from './overlay';
import { Popup, type PopupHandlers } from './popup';
import { Scanner } from './scanner';

/** Worklet/tap latency: pad clips so the first and last syllables aren't cut. */
const AUDIO_PAD_S = 0.25;
/** DOM sites: send the late context after this many following cues, or this much playback. */
const LATE_CONTEXT_PLAYBACK_S = 20;
/** Child frames stop looking for a <video> after this long (ads, widgets). */
const SUBFRAME_VIDEO_TIMEOUT_MS = 30_000;

export interface ScanHitEvent { results: LookupResult[]; rect: DOMRect; cue: Cue }

export interface StartOptions {
  loadSettings?: () => Promise<Settings>;
  /** video/navigation polling interval (ms) */
  pollMs?: number;
  doc?: Document;
}

export interface SiteController {
  /** Resolves once the first video is mounted and attached (or startup gave up). */
  ready: Promise<void>;
  store: CueStore;
  overlay(): Overlay | null;
  media(): MediaInfo | null;
  /** Same path as a scanner hit; returns the handlers given to the popup (null if no video). */
  hit(h: ScanHitEvent): PopupHandlers | null;
  closePopup(): void;
  dispose(): void;
}

interface Session {
  video: HTMLVideoElement;
  mounted: Mounted;
  overlay: Overlay;
  popup: Popup;
  scanner: Scanner;
  attachment: Attachment;
  teardown: (() => void)[];
}

export function startSite(adapter: SiteAdapter, opts: StartOptions = {}): SiteController {
  const doc = opts.doc ?? document;
  const win = doc.defaultView ?? window;
  const pollMs = opts.pollMs ?? 1000;
  const isTop = win.top === win;
  const store = new CueStore();
  let settings: Settings = DEFAULT_SETTINGS;
  let media: MediaInfo | null = adapter.mediaInfo(doc);
  let session: Session | null = null;
  let disposed = false;
  let pausedByUs = false;
  let recorder: AudioRecorder | null = null;
  let recorderPending = false;
  const lateContext = new Set<() => void>(); // each entry flushes (sends) and stops one watcher
  const stops: (() => void)[] = [];

  // --- video discovery ---------------------------------------------------------------------

  const waitForVideo = (): Promise<HTMLVideoElement | null> => new Promise((resolve) => {
    const started = Date.now();
    const tick = () => {
      if (disposed) return resolve(null);
      const v = adapter.findVideo(doc);
      if (v) return resolve(v);
      if (!isTop && Date.now() - started > SUBFRAME_VIDEO_TIMEOUT_MS) return resolve(null);
      setTimeout(tick, pollMs);
    };
    tick();
  });

  // --- native captions ---------------------------------------------------------------------

  let nativeStyle: HTMLStyleElement | null = null;
  const hideNative = () => {
    if (!adapter.nativeCaptionCss || nativeStyle) return;
    nativeStyle = doc.createElement('style');
    nativeStyle.dataset.kotobaMine = 'native-captions';
    nativeStyle.textContent = adapter.nativeCaptionCss;
    (doc.head ?? doc.documentElement).appendChild(nativeStyle);
  };
  const showNative = () => { nativeStyle?.remove(); nativeStyle = null; };

  // --- audio (YouTube only): created lazily inside a user gesture --------------------------

  let recorderGen = 0; // bumps on drop so an in-flight create() for the old video is discarded
  const ensureRecorder = (video: HTMLVideoElement) => {
    if (!adapter.capturesMedia || recorder || recorderPending) return;
    recorderPending = true;
    const gen = recorderGen;
    AudioRecorder.create(video).then(
      (r) => {
        if (gen !== recorderGen) { r?.dispose(); return; }
        recorderPending = false;
        if (disposed || session?.video !== video) r?.dispose();
        else recorder = r; // null: retried on the next gesture
      },
      (e) => {
        if (gen === recorderGen) recorderPending = false;
        console.warn('[kotoba-mine] audio recorder', e);
      },
    );
  };
  /** Also used on navigation so a new video's clips can't contain the old video's samples. */
  const dropRecorder = () => { recorderGen++; recorderPending = false; recorder?.dispose(); recorder = null; };

  // --- pause / resume ----------------------------------------------------------------------

  const resume = () => {
    const v = session?.video;
    if (!pausedByUs || !v) return;
    pausedByUs = false;
    try { void Promise.resolve(v.play()).catch(() => {}); } catch { /* ignore */ }
  };

  // --- late context for DOM sites ----------------------------------------------------------

  const watchLateContext = (noteId: number, cue: Cue, video: HTMLVideoElement) => {
    const n = settings.contextLines;
    const startedAt = video.currentTime;
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      offStore();
      video.removeEventListener('timeupdate', check);
      lateContext.delete(finish);
      const { before, after } = store.context(cue, n);
      send('mine.context', { noteId, context: [...before, ...after] })
        .catch((e) => console.warn('[kotoba-mine] late context', e));
    };
    const check = () => {
      if (store.context(cue, n).after.length >= n || video.currentTime - startedAt >= LATE_CONTEXT_PLAYBACK_S) finish();
    };
    const offStore = store.onChange(check);
    video.addEventListener('timeupdate', check);
    lateContext.add(finish);
    check();
  };
  const flushLateContext = () => { for (const f of [...lateContext]) f(); };

  // --- mining ------------------------------------------------------------------------------

  const currentMedia = async (): Promise<MediaInfo> =>
    media ?? (await requestTopMediaInfo()) ?? { site: adapter.id, url: win.location.href, showTitle: doc.title || adapter.id };

  const mineEntry = async (entry: DictEntry, matchedText: string, cue: Cue): Promise<void> => {
    const s = session;
    if (!s) throw new Error('The video is no longer available.');
    const { before, after } = store.context(cue, settings.contextLines);
    const req: MineRequest = {
      entry, matchedText, cue,
      context: [...before, ...after],
      contextComplete: s.attachment.contextComplete,
      media: await currentMedia(),
      timestamp: Date.now(),
    };
    if (adapter.capturesMedia) {
      const off = store.offset; // cue time -> media time
      const shot = captureFrame(s.video);
      if (shot) req.screenshot = shot;
      const audio = recorder?.clip(cue.start + off - AUDIO_PAD_S, cue.end + off + AUDIO_PAD_S);
      if (audio) req.audio = audio;
      const ctx = recorder?.clip((before[0]?.start ?? cue.start - 3) + off, (after.at(-1)?.end ?? cue.end + 3) + off);
      if (ctx) req.contextAudio = ctx;
    }
    const { noteId } = await send('mine', req);
    if (!req.contextComplete && session === s) watchLateContext(noteId, cue, s.video);
  };

  const onHit = (h: ScanHitEvent): PopupHandlers | null => {
    const s = session;
    if (!s) return null;
    if (settings.pauseOnLookup && !s.video.paused) {
      s.video.pause();
      pausedByUs = true;
    }
    const handlers: PopupHandlers = {
      onAdd: (entry, matchedText) => mineEntry(entry, matchedText, h.cue),
      existingCount: (word) => send('anki.countExisting', { word }),
    };
    s.popup.open(h.results, h.rect, handlers);
    return handlers;
  };

  // --- session lifecycle -------------------------------------------------------------------

  const openSession = (video: HTMLVideoElement) => {
    const mounted = mountRoot(video);
    const overlay = new Overlay(mounted.root, settings);
    const popup = new Popup(mounted.root);
    const scanner = new Scanner(overlay, { modifier: settings.scanModifier, onHit: (h) => { onHit(h); } });
    popup.onClose = () => { scanner.reset(); resume(); };

    const render = () => {
      const cue = store.at(video.currentTime);
      if (cue !== overlay.cue) overlay.show(cue);
    };
    // Hide the site's own captions only while we actually have cues to show instead, so e.g.
    // YouTube viewers with English captions keep them.
    const syncNative = () => { if (store.size) hideNative(); else showNative(); };
    const offStore = store.onChange(() => { render(); syncNative(); });
    for (const ev of ['timeupdate', 'seeked', 'loadeddata']) video.addEventListener(ev, render);
    // A play the user started themselves means closing the popup must not "resume" anything.
    const onPlay = () => { pausedByUs = false; };
    video.addEventListener('play', onPlay);

    // Any page gesture may start the audio recorder (Web Audio needs a user activation), so it
    // is already buffering by the first lookup. ensureRecorder is idempotent.
    const onGesture = () => ensureRecorder(video);
    doc.addEventListener('keydown', onGesture, true);
    doc.addEventListener('pointerdown', onGesture, true);

    session = {
      video, mounted, overlay, popup, scanner,
      attachment: adapter.attach(video, store),
      teardown: [
        offStore,
        () => { for (const ev of ['timeupdate', 'seeked', 'loadeddata']) video.removeEventListener(ev, render); },
        () => video.removeEventListener('play', onPlay),
        () => doc.removeEventListener('keydown', onGesture, true),
        () => doc.removeEventListener('pointerdown', onGesture, true),
      ],
    };
    render();
    syncNative();
  };

  const closeSession = () => {
    const s = session;
    if (!s) return;
    pausedByUs = false; // never auto-resume across an episode change / teardown
    s.popup.close();
    s.attachment.dispose();
    s.scanner.dispose();
    for (const f of s.teardown) f();
    s.mounted.dispose();
    showNative();
    session = null;
  };

  const resetCues = () => {
    flushLateContext(); // send what we have before the cues go away
    store.clear();
    store.offset = 0;
  };

  /** The page's <video> went away or changed: tear down and look for the new one. */
  const restart = async () => {
    resetCues();
    closeSession();
    dropRecorder();
    const v = await waitForVideo();
    if (v && !disposed && !session) openSession(v);
  };

  const episodeKey = (x: MediaInfo | null) => x && `${x.showTitle}\u0000${x.seasonNumber ?? ''}\u0000${x.episodeNumber ?? ''}`;

  const onNavigate = (m: MediaInfo | null, reason: NavigationReason) => {
    if (reason === 'media') {
      const prev = media;
      if (m) media = m;
      // Crunchyroll picks its subtitles from the metadata: new episode metadata = new subtitles.
      if (adapter.id === 'crunchyroll' && m && episodeKey(m) !== episodeKey(prev)) reattach(m);
      return;
    }
    reattach(m);
  };

  /** New page/episode: the previous episode's cues and metadata must never show again. */
  const reattach = (m: MediaInfo | null) => {
    media = m;
    resetCues();
    dropRecorder();
    const s = session;
    if (!s) return;
    pausedByUs = false;
    s.popup.close();
    s.overlay.show(null);
    s.attachment.dispose();
    if (adapter.findVideo(doc) === s.video && s.video.isConnected) {
      s.attachment = adapter.attach(s.video, store);
    } else {
      void restart();
    }
  };

  const ready = (async () => {
    try {
      settings = await (opts.loadSettings ?? loadStoredSettings)();
    } catch (e) {
      console.warn('[kotoba-mine] settings', e);
    }
    if (disposed) return;
    stops.push(onSettingsChanged((s) => {
      settings = s;
      session?.overlay.applySettings(s);
      session?.scanner.setModifier(s.scanModifier);
    }));
    const video = await waitForVideo();
    if (!video || disposed) return;
    openSession(video);
    stops.push(watchNavigation(adapter, onNavigate, { intervalMs: pollMs, doc }));
    if (!isTop) stops.push(onTopNavigation((m) => onNavigate(m, 'url'), win));
    const alive = setInterval(() => { if (session && !session.video.isConnected) void restart(); }, pollMs);
    stops.push(() => clearInterval(alive));
  })();

  return {
    ready,
    store,
    overlay: () => session?.overlay ?? null,
    media: () => media,
    hit: onHit,
    closePopup: () => session?.popup.close(),
    dispose() {
      if (disposed) return;
      disposed = true;
      for (const f of stops) f();
      resetCues();
      closeSession();
      dropRecorder();
    },
  };
}

/** Entry point (content.js, every frame at document_start). */
export function boot(): void {
  const adapter = pickAdapter(location);
  if (!adapter) return;
  // Must run before the player loads so the fetch/XHR hook sees the timedtext request.
  if (adapter.id === 'youtube') injectYoutubeMainWorld();
  if (window.top === window) {
    serveMediaInfo(adapter);
    watchNavigation(adapter, (m, reason) => { if (reason === 'url') broadcastNavigation(m); });
  }
  startSite(adapter);
}
