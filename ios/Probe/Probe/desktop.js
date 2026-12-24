// Runs among the page's own scripts. Desktop mode names the browser as Safari on a Mac but still reports
// a touchscreen, which gives the phone away. Answer as a Mac would. Does nothing in phone mode.
(() => {
  if (navigator.platform !== 'MacIntel') return;
  Object.defineProperty(Navigator.prototype, 'maxTouchPoints', { get: () => 0, configurable: true });
  for (const target of [window, Document.prototype, HTMLElement.prototype]) {
    for (const name of ['ontouchstart', 'ontouchmove', 'ontouchend', 'ontouchcancel']) delete target[name];
  }
})();
