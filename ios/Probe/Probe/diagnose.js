// Runs among the page's own scripts and only watches: notes which playback step fails, so the app's
// Details screen can show it. It changes no request or answer. Addresses are cut down to host and path
// with IDs blanked, and no headers, cookies, keys or bodies are recorded.
(() => {
  const send = (text) => { try { window.webkit.messageHandlers.diagnose.postMessage(String(text)); } catch { /* not in the app */ } };
  const reason = (e) => `${e?.name ?? 'Error'}: ${String(e?.message ?? e).slice(0, 160)}`;
  const where = (url) => {
    try {
      const u = new URL(url, location.href);
      return u.host + u.pathname.split('/').map((p) => (/\d/.test(p) && p.length > 5) || p.length > 24 ? '…' : p).join('/');
    } catch { return '(address)'; }
  };

  const { fetch: realFetch } = window;
  window.fetch = function (input, init) {
    const result = realFetch.apply(this, arguments);
    const at = where(input?.url ?? input);
    result.then((r) => { if (r.status >= 400) send(`HTTP ${r.status} ${at}`); },
      (e) => { if (e?.name !== 'AbortError') send(`Request failed ${at} (${reason(e)})`); });
    return result;
  };
  const { open } = XMLHttpRequest.prototype;
  XMLHttpRequest.prototype.open = function (method, url) {
    this.addEventListener('loadend', () => { if (this.status >= 400) send(`HTTP ${this.status} ${where(url)}`); });
    this.addEventListener('error', () => send(`Request failed ${where(url)}`));
    return open.apply(this, arguments);
  };

  const askAccess = navigator.requestMediaKeySystemAccess;
  if (askAccess) {
    Navigator.prototype.requestMediaKeySystemAccess = function (system) {
      const result = askAccess.apply(this, arguments);
      result.then(() => send(`Copy protection ${system}: available`), (e) => send(`Copy protection ${system}: refused (${reason(e)})`));
      return result;
    };
  }
  for (const [owner, name, label] of [
    [window.MediaKeys, 'setServerCertificate', 'Set certificate'],
    [window.MediaKeySession, 'generateRequest', 'Ask for licence'],
    [window.MediaKeySession, 'update', 'Accept licence'],
  ]) {
    const real = owner?.prototype[name];
    if (!real) continue;
    owner.prototype[name] = function () {
      const result = real.apply(this, arguments);
      result.then(() => send(`${label}: ok`), (e) => send(`${label}: failed (${reason(e)})`));
      return result;
    };
  }
  document.addEventListener('error', (e) => {
    if (e.target instanceof HTMLMediaElement && e.target.error) send(`Video error ${e.target.error.code} ${e.target.error.message}`);
  }, true);

  if (window !== window.top) return;
  const has = (name) => `${name}: ${name in window ? 'yes' : 'no'}`;
  send(['MediaSource', 'ManagedMediaSource', 'MediaKeys', 'WebKitMediaKeys'].map(has).join(', '));
  if (!askAccess) return;
  // Asked through the original function, so this is what the phone offers whatever the site tries.
  askAccess.call(navigator, 'com.apple.fps', [{
    initDataTypes: ['cenc', 'sinf', 'skd'],
    videoCapabilities: [{ contentType: 'video/mp4; codecs="avc1.42E01E"' }],
  }]).then(() => send('Phone offers FairPlay here: yes'), (e) => send(`Phone offers FairPlay here: no (${reason(e)})`));
})();
