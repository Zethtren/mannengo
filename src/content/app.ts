// Content-script wiring: pick the site adapter, wait for the main <video>, mount the overlay,
// feed cues, scan, look up, mine. Runs only in the frame that owns the video.
import { AudioRecorder } from '../media/audioRecorder';
import { captureFrame } from '../media/screenshot';
import { send } from '../shared/messaging';
import { DEFAULT_SETTINGS, loadSettings as loadStoredSettings, onSettingsChanged, type Settings } from '../shared/settings';
import type { Cue, DictEntry, LookupResult, MediaBlob, MediaInfo, MineRequest } from '../shared/types';
import { pickAdapter, watchNavigation, type Attachment, type NavigationReason, type SiteAdapter } from '../sites/adapter';
import { broadcastNavigation, onTopNavigation, requestTopMediaInfo, serveMediaInfo } from '../sites/frames';
import { injectYoutubeMainWorld } from '../sites/youtube';
import { CueStore } from '../subtitles/cueStore';
import { mountRoot, type Mounted } from './mount';
import { Overlay } from './overlay';
import { reserveCss } from './dock';
import { iphoneApp } from '../shared/iphoneApp';
import { Popup, type PopupHandlers } from './popup';
import { watchPointerLeave } from './leaveWatcher';
import { Scanner } from './scanner';

/** Time allowed to cross the gap between subtitle and popup before 'mouse left' counts. */
const LEAVE_GRACE_MS = 300;

/** Worklet/tap latency: pad clips so the first and last syllables aren't cut. */
const AUDIO_PAD_S = 0.25;
/** DOM sites: send the late context after this many following cues, or this much playback. */
const LATE_CONTEXT_PLAYBACK_S = 20;
/** YouTube: treat a pending clip as final once playback is this far past its end without capture. */
const AUDIO_STALL_S = 1.5;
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

/** The mousedown landed on the video or on site UI layered over it. */
function overPlayer(video: HTMLVideoElement, e: MouseEvent): boolean {
  if (e.target === video) return true;
  const r = video.getBoundingClientRect();
  return r.width > 0 && r.height > 0
    && e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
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
  let cueGen = 0; // bumps whenever the cues (and recorder) of the current episode go away
  let pausedByUs = false;
  /** Active while the popup is open and settings.resumeOnLeave is on. */
  let stopLeaveWatch: (() => void) | null = null;
  let recorder: AudioRecorder | null = null;
  let recorderPending = false;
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
    nativeStyle.dataset.mannengo = 'native-captions';
    nativeStyle.textContent = adapter.nativeCaptionCss;
    (doc.head ?? doc.documentElement).appendChild(nativeStyle);
  };
  const showNative = () => { nativeStyle?.remove(); nativeStyle = null; };

  // --- audio (YouTube only): created lazily inside a user gesture --------------------------

  let recorderGen = 0; // bumps on drop so an in-flight create() for the old video is discarded
  const ensureRecorder = (video: HTMLVideoElement) => {
    if (!adapter.capturesMedia || recorder || recorderPending) return;
    if (iphoneApp()) return; // iOS gives Web Audio only silence for streamed video (WebKit bug 180696)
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
        console.warn('[mannengo] audio recorder', e);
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

  // --- late completion (DOM-site context, YouTube audio) -----------------------------------
  //
  // 'mine' adds the note at once. When the context (DOM sites) or the audio (YouTube, still in the
  // future at Add time) isn't final yet, exactly one 'mine.context' follows carrying the final
  // MineRequest; the background keeps no state in between. Pending follow-ups are flushed with
  // whatever is available on navigation / teardown / pagehide.

  interface AudioPlan {
    rec: AudioRecorder;
    audio?: [number, number];   // media-time range still missing for the sentence clip
    context?: [number, number]; // ... and for the context clip
    /** Clamped clips cut at Add time: fallback when the recorder is gone by completion time. */
    precut?: { audio?: MediaBlob; context?: MediaBlob };
  }

  /** Final 'mine.context' message; pending clips are cut from whatever is buffered now. */
  const sendCompletion = (noteId: number, req: MineRequest, plan: AudioPlan | null) => {
    const final: MineRequest = { ...req, contextComplete: true, audioPending: false };
    if (plan?.audio) { const a = plan.rec.clip(...plan.audio, true) ?? plan.precut?.audio; if (a) final.audio = a; }
    if (plan?.context) { const c = plan.rec.clip(...plan.context, true) ?? plan.precut?.context; if (c) final.contextAudio = c; }
    // The sentence clip already went out with 'mine'; only resend it if the AI needs it as fallback.
    if (plan && !plan.audio && final.contextAudio) delete final.audio;
    send('mine.context', { noteId, context: final.context, req: final })
      .catch((e) => console.warn('[mannengo] late completion', e));
  };

  const followUps = new Set<() => void>(); // each entry flushes (sends) and stops one watcher

  const watchFollowUp = (noteId: number, req: MineRequest, video: HTMLVideoElement, plan: AudioPlan | null) => {
    const n = settings.contextLines;
    const { cue } = req;
    const startedAt = video.currentTime;
    const audioEnd = Math.max(plan?.audio?.[1] ?? -Infinity, plan?.context?.[1] ?? -Infinity);
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      offStore();
      video.removeEventListener('timeupdate', check);
      followUps.delete(finish);
      let context = req.context;
      if (!req.contextComplete) {
        const { before, after } = store.context(cue, n);
        context = [...before, ...after];
      }
      sendCompletion(noteId, { ...req, context }, plan);
    };
    const check = () => {
      const contextDone = req.contextComplete
        || store.context(cue, n).after.length >= n
        || video.currentTime - startedAt >= LATE_CONTEXT_PLAYBACK_S;
      // Captured up to the clip end; or playback is well past it (capture stopped, seeked away).
      const audioDone = !plan
        || (plan.rec.bufferedEnd ?? -Infinity) >= audioEnd
        || video.currentTime >= audioEnd + AUDIO_STALL_S;
      if (contextDone && audioDone) finish();
    };
    const offStore = store.onChange(check);
    video.addEventListener('timeupdate', check);
    followUps.add(finish);
    check();
  };
  const flushFollowUps = () => { for (const f of [...followUps]) f(); };

  // --- mining ------------------------------------------------------------------------------

  const currentMedia = async (): Promise<MediaInfo> =>
    media ?? (await requestTopMediaInfo()) ?? { site: adapter.id, url: win.location.href, showTitle: doc.title || adapter.id };

  const mineEntry = async (entry: DictEntry, matchedText: string, cue: Cue, result?: LookupResult): Promise<void> => {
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
    const alternatives = result?.entries.filter((e) => e.id !== entry.id) ?? [];
    if (alternatives.length) req.alternatives = alternatives;
    let plan: AudioPlan | null = null;
    if (adapter.capturesMedia) {
      const off = store.offset; // cue time -> media time
      const shot = captureFrame(s.video);
      if (shot) req.screenshot = shot;
      const rec = recorder;
      if (rec) {
        const audioRange: [number, number] = [cue.start + off - AUDIO_PAD_S, cue.end + off + AUDIO_PAD_S];
        const ctxRange: [number, number] = [(before[0]?.start ?? cue.start - 3) + off, (after.at(-1)?.end ?? cue.end + 3) + off];
        // A range that ends in the past is cut now (clamped to what is buffered); one that ends
        // in the future (usual with pause-on-lookup) is sent later by the follow-up.
        const isPast = (r: [number, number]) => (rec.bufferedEnd ?? -Infinity) >= r[1] || s.video.currentTime >= r[1] + AUDIO_STALL_S;
        const p: AudioPlan = { rec };
        if (isPast(audioRange)) req.audio = rec.clip(...audioRange, true); else p.audio = audioRange;
        if (isPast(ctxRange)) req.contextAudio = rec.clip(...ctxRange, true); else p.context = ctxRange;
        if (!req.audio) delete req.audio;
        if (!req.contextAudio) delete req.contextAudio;
        if (p.audio || p.context) {
          // Cut what is buffered now, before awaiting 'mine': a navigation meanwhile drops the recorder.
          p.precut = {
            ...(p.audio ? { audio: rec.clip(...p.audio, true) } : {}),
            ...(p.context ? { context: rec.clip(...p.context, true) } : {}),
          };
          plan = p;
          req.audioPending = true;
        }
      }
    }
    const gen = cueGen;
    const { noteId } = await send('mine', req);
    if (!req.contextComplete || plan) {
      if (gen === cueGen && session === s && !disposed) watchFollowUp(noteId, req, s.video, plan);
      // Episode / video changed or torn down while adding: the follow-ups were already flushed and
      // the store now belongs to something else. Complete now with what was captured at Add time.
      else sendCompletion(noteId, req, plan);
    }
  };

  const pauseForLookup = (video: HTMLVideoElement) => {
    if (!settings.pauseOnLookup || video.paused) return;
    video.pause();
    pausedByUs = true;
  };

  const onHit = (h: ScanHitEvent): PopupHandlers | null => {
    const s = session;
    if (!s) return null;
    pauseForLookup(s.video);
    const handlers: PopupHandlers = {
      onAdd: (entry, matchedText, result) => mineEntry(entry, matchedText, h.cue, result),
      existingCount: (word) => send('anki.countExisting', { word }),
      ...(iphoneApp() && { addedLabel: settings.sendCards === 'now' ? '✓ Sending…' : '✓ Waiting to send' }),
    };
    s.popup.open(h.results, h.rect, handlers);
    if (settings.resumeOnLeave && s.popup.isOpen() && !stopLeaveWatch) {
      stopLeaveWatch = watchPointerLeave(doc, s.mounted.host, LEAVE_GRACE_MS, () => {
        stopLeaveWatch = null;
        s.popup.close(); // onClose resumes playback we paused
      });
    }
    return handlers;
  };

  // --- session lifecycle -------------------------------------------------------------------

  /** Where lookups show. The host also says how much room they need, for the iPhone app's Fill to leave free. */
  const place = (host: HTMLElement, popup: Popup) => {
    popup.setPlacement(settings.popupPlacement);
    host.dataset.panel = settings.popupPlacement;
    host.dataset.panelSize = reserveCss(settings.popupPlacement);
  };

  const openSession = (video: HTMLVideoElement) => {
    const mounted = mountRoot(video);
    const overlay = new Overlay(mounted.root, settings);
    const popup = new Popup(mounted.root);
    place(mounted.host, popup);
    const scanner = new Scanner(overlay, {
      modifier: settings.scanModifier,
      // The next line may have started while the dictionary was asked: show the tapped one again.
      beforeHit: (cue) => { pauseForLookup(video); if (video.paused) overlay.bringBack(cue); },
      onHit: (h) => { onHit(h); },
    });
    popup.onClose = (click) => {
      stopLeaveWatch?.(); stopLeaveWatch = null;
      scanner.reset();
      // A click on the player (video or the site's controls over it) is the site's to handle: it
      // toggles playback itself, so resuming here would get undone. Just forget our pause.
      if (click && overPlayer(video, click)) pausedByUs = false;
      else resume();
      render();
    };

    const render = () => {
      const cue = store.at(video.currentTime);
      if (cue === overlay.cue) return;
      overlay.show(cue);
      if (!cue?.text) return;
      void scanner.prefetch(cue.text).then((segs) => { if (segs) overlay.setSegments(cue, segs, store.readings()); });
      // The next line too, so its furigana is there from the start.
      const next = store.context(cue, 1).after[0];
      if (next?.text) void scanner.prefetch(next.text);
    };
    // Hide the site's own captions only while we actually have cues to show instead, so e.g.
    // YouTube viewers with English captions keep them.
    const syncNative = () => { if (store.size) hideNative(); else showNative(); };
    const offStore = store.onChange(() => { render(); syncNative(); });
    // A paused video reports its time once more; the line that was looked up stays until the lookup closes.
    const onTime = () => { if (!(video.paused && popup.isOpen())) render(); };
    video.addEventListener('timeupdate', onTime);
    for (const ev of ['seeked', 'loadeddata']) video.addEventListener(ev, render);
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
        () => { video.removeEventListener('timeupdate', onTime); for (const ev of ['seeked', 'loadeddata']) video.removeEventListener(ev, render); },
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
    cueGen++;
    flushFollowUps(); // send what we have before the cues (and the recorder) go away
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
      console.warn('[mannengo] settings', e);
    }
    if (disposed) return;
    stops.push(onSettingsChanged((s) => {
      settings = s;
      session?.overlay.applySettings(s);
      session?.scanner.setModifier(s.scanModifier);
      if (session) place(session.mounted.host, session.popup);
    }));
    const video = await waitForVideo();
    if (!video || disposed) return;
    openSession(video);
    stops.push(watchNavigation(adapter, onNavigate, { intervalMs: pollMs, doc }));
    if (!isTop) stops.push(onTopNavigation((m) => onNavigate(m, 'url'), win));
    // Closing the tab or leaving the page: send pending follow-ups with what we have.
    const onPageHide = () => flushFollowUps();
    win.addEventListener('pagehide', onPageHide);
    stops.push(() => win.removeEventListener('pagehide', onPageHide));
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
