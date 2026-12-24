// Runs in every frame of the page, apart from the page's own scripts. Reports the frame's main
// video to the app once a second, and stretches it over the whole screen on request.
(() => {
  const CHAIN = 'data-mannengo-chain';   // every element that contains the video
  const TARGET = 'data-mannengo-target'; // the video, or the iframe that holds it

  const sheet = new CSSStyleSheet();
  sheet.replaceSync(`
    [${CHAIN}] {
      background: #000 !important;
      /* These would make "fixed" relative to the element instead of the screen, or cut the video off. */
      transform: none !important; translate: none !important; scale: none !important; rotate: none !important;
      filter: none !important; backdrop-filter: none !important; perspective: none !important;
      contain: none !important; container-type: normal !important; will-change: auto !important;
      overflow: visible !important; clip-path: none !important; mask: none !important;
      opacity: 1 !important; z-index: 2147483646 !important;
    }
    [${CHAIN}] > :not([${CHAIN}]):not([${TARGET}]):not(mannengo-root) { visibility: hidden !important; }
    [${TARGET}] {
      /* The --mannengo-* lengths leave room for the lookup panel (see makeRoom). */
      position: fixed !important; margin: 0 !important; border: 0 !important;
      inset: var(--mannengo-top, 0px) auto auto var(--mannengo-left, 0px) !important;
      width: calc(100% - var(--mannengo-left, 0px) - var(--mannengo-right, 0px)) !important;
      height: var(--mannengo-height, calc(100% - var(--mannengo-bottom, 0px))) !important; max-width: none !important; max-height: none !important;
      transform: none !important; object-fit: contain !important; background: #000 !important;
      visibility: visible !important; opacity: 1 !important; z-index: 2147483647 !important;
      touch-action: none !important; -webkit-touch-callout: none !important; -webkit-user-drag: none !important;
      user-select: none !important; -webkit-user-select: none !important;
    }`);

  function* videosIn(root) {
    yield* root.querySelectorAll('video');
    for (const el of root.querySelectorAll('*')) if (el.shadowRoot) yield* videosIn(el.shadowRoot);
  }

  const area = (v) => { const r = v.getBoundingClientRect(); return r.width * r.height; };
  /** The playing video, else the largest one. */
  function mainVideo() {
    return [...videosIn(document)].sort((a, b) => (a.paused - b.paused) || (area(b) - area(a)))[0];
  }

  let marked = [];
  function unmark() {
    for (const el of marked) { el.removeAttribute(CHAIN); el.removeAttribute(TARGET); }
    marked = [];
    delete document.querySelector('mannengo-root')?.dataset.roomBelow;
  }
  function mark(target) {
    unmark();
    target.setAttribute(TARGET, '');
    marked.push(target);
    let node = target;
    for (;;) {
      const root = node.getRootNode();
      if (!root.adoptedStyleSheets.includes(sheet)) root.adoptedStyleSheets = [...root.adoptedStyleSheets, sheet];
      node = node.parentElement ?? root.host;
      if (!node) break;
      node.setAttribute(CHAIN, '');
      marked.push(node);
    }
  }

  /** Leave free the space Mannengo's docked lookup panel asks for, so the video never changes size. */
  const SIDES = ['left', 'right', 'bottom'];
  function makeRoom() {
    const target = marked[0];
    if (!target) return;
    const { panel, panelSize } = document.querySelector('mannengo-root')?.dataset ?? {};
    // Upright, the video goes to the top at its own shape. Below it come the subtitles, lookups and the app's buttons.
    const upright = innerHeight > innerWidth;
    const root = document.querySelector('mannengo-root');
    const points = (n) => Math.round(n * innerHeight / Math.max(screen.width, screen.height)); // pages can count in smaller pixels
    // A player in a frame of its own gets the whole screen, and does all this inside that frame.
    const stack = upright && target.localName !== 'iframe';
    // The buttons (ProbeApp.swift) take 60 points and the home indicator 34.
    if (root) { if (stack) root.dataset.roomBelow = points(94); else delete root.dataset.roomBelow; }
    const shape = target.videoWidth ? target.videoHeight / target.videoWidth : 9 / 16;
    const set = (name, value) => (value ? target.style.setProperty(name, value) : target.style.removeProperty(name));
    set('--mannengo-top', stack && `${points(cutout)}px`);
    set('--mannengo-height', stack && `min(${shape * 100}vw, 55vh)`);
    for (const side of SIDES) set(`--mannengo-${side}`, side === panel && !upright && panelSize);
  }

  let cutout = 0; // height of the camera cutout in points, from the app: pages don't all learn it from CSS
  function fillWith(target, on) {
    if (on && target) { mark(target); makeRoom(); } else unmark();
    // The page around this frame has to stretch the frame itself.
    if (window.parent !== window) window.parent.postMessage({ mannengoProbeFill: on }, '*');
  }

  window.addEventListener('resize', makeRoom);

  window.addEventListener('message', (e) => {
    if (typeof e.data?.mannengoProbeFill !== 'boolean') return;
    const frame = [...document.querySelectorAll('iframe')].find((f) => f.contentWindow === e.source);
    if (frame) fillWith(frame, e.data.mannengoProbeFill);
  });

  const protectedVideos = new WeakSet();
  for (const type of ['encrypted', 'webkitneedkey']) {
    document.addEventListener(type, (e) => protectedVideos.add(e.target), true);
  }

  globalThis.mannengoProbe = {
    fill(on, top) { cutout = top; fillWith(mainVideo(), on); },
    togglePlay() { const v = mainVideo(); if (v?.paused) void v.play(); else v?.pause(); },
  };

  // While filling, the site sees no touches: YouTube, for one, would shrink a dragged video into its mini
  // player. A tap shows the app's controls; with a lookup open it closes that, and the video plays on.
  // Subtitles and lookups (mannengo-root) keep theirs. Browser.swift turns off the web view's own gestures.
  let lookupWasOpen = false;
  const onScreen = (e) => marked.length > 0 && !e.composedPath().some((n) => n.localName === 'mannengo-root');
  window.addEventListener('pointerdown', () => {
    lookupWasOpen = !!document.querySelector('mannengo-root')?.hasAttribute('data-lookup');
  }, true);
  const hide = (e) => {
    if (!onScreen(e)) return;
    if (e.type === 'touchmove' || e.type === 'dragstart' || e.type === 'contextmenu') e.preventDefault();
    // Mannengo closes a lookup when it sees these.
    if (lookupWasOpen && e.type.startsWith('mouse')) return;
    e.stopImmediatePropagation();
  };
  for (const type of ['touchstart', 'touchmove', 'touchend', 'touchcancel', 'pointerdown', 'pointermove', 'pointerup', 'pointercancel',
    'mousedown', 'mousemove', 'mouseup', 'dragstart', 'contextmenu']) {
    window.addEventListener(type, hide, { capture: true, passive: false });
  }
  window.addEventListener('click', (e) => {
    if (!onScreen(e)) return;
    e.stopImmediatePropagation();
    e.preventDefault();
    if (lookupWasOpen) void mainVideo()?.play();
    else window.webkit.messageHandlers.probe.postMessage('tap');
  }, true);

  setInterval(() => {
    // The page replaced the player while it filled the screen, or moved it elsewhere: carry on with it there.
    const [target, around] = marked;
    if (target && (!target.isConnected || (target.parentElement ?? target.getRootNode().host) !== around)) fillWith(mainVideo(), true);
    makeRoom();
    const v = mainVideo();
    if (!v) return;
    window.webkit.messageHandlers.probe.postMessage({
      time: v.currentTime, playing: !v.paused && !v.ended && v.readyState > 2,
      width: v.videoWidth, height: v.videoHeight,
      protected: !!v.mediaKeys || !!v.webkitKeys || protectedVideos.has(v),
      error: v.error ? `code ${v.error.code} ${v.error.message}`.trim() : null,
    });
  }, 1000);
})();
