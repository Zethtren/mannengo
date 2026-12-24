// Runs among the page's own scripts. iPhones refuse full screen for anything but a bare video, so sites
// say it isn't supported. Offer it, and have the app fill the screen with the video instead.
(() => {
  const fill = function () { window.webkit.messageHandlers.fill.postMessage(true); return Promise.resolve(); };
  for (const name of ['requestFullscreen', 'webkitRequestFullscreen', 'webkitRequestFullScreen']) {
    Object.defineProperty(Element.prototype, name, { value: fill, configurable: true, writable: true });
  }
  for (const name of ['webkitEnterFullscreen', 'webkitEnterFullScreen']) {
    Object.defineProperty(HTMLVideoElement.prototype, name, { value: fill, configurable: true, writable: true });
  }
  // The third way into Apple's own player, which would cover our subtitles.
  const setMode = HTMLVideoElement.prototype.webkitSetPresentationMode;
  if (setMode) {
    HTMLVideoElement.prototype.webkitSetPresentationMode = function (mode) {
      return mode === 'fullscreen' ? void fill() : setMode.call(this, mode);
    };
  }
  for (const name of ['fullscreenEnabled', 'webkitFullscreenEnabled']) {
    Object.defineProperty(Document.prototype, name, { get: () => true, configurable: true });
  }
})();
