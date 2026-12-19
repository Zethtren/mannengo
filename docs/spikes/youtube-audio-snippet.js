// Kotoba Mine spike: YouTube audio capture in Safari. Paste into Web Inspector console.
// Usage: __km.dump(5) -> logs RMS + downloads WAV of last 5 s. __km.stop() -> remove tap, audio keeps playing.
(() => {
  const RING_SECONDS = 30;
  const log = (...a) => console.log('[km]', ...a);
  if (window.__km && window.__km.dispose) { try { window.__km.dispose(); } catch (e) { log('dispose error', e); } }

  const video = document.querySelector('video.html5-main-video') || document.querySelector('video');
  if (!video) { log('no <video> found'); return; }

  // A media element can only ever have ONE MediaElementAudioSourceNode, so reuse ctx+src across re-pastes.
  let ctx = video.__kmCtx, src = video.__kmSrc;
  if (!ctx || ctx.state === 'closed' || !src) {
    ctx = new (window.AudioContext || window.webkitAudioContext)();
    src = ctx.createMediaElementSource(video);
    src.connect(ctx.destination); // keeps audible playback
    video.__kmCtx = ctx; video.__kmSrc = src;
  }

  const sr = ctx.sampleRate;
  const ring = new Float32Array(Math.round(RING_SECONDS * sr));
  let w = 0, filled = 0, path = 'none', tap = null, stopped = false, clickHandler = null;

  const push = (chunk) => {
    for (let i = 0; i < chunk.length; i++) { ring[w] = chunk[i]; w = (w + 1) % ring.length; }
    filled = Math.min(ring.length, filled + chunk.length);
  };

  const workletCode = `
    class KmTap extends AudioWorkletProcessor {
      process(inputs) {
        const ch = inputs[0];
        if (ch && ch.length) {
          const n = ch[0].length, mono = new Float32Array(n);
          for (let c = 0; c < ch.length; c++) for (let i = 0; i < n; i++) mono[i] += ch[c][i] / ch.length;
          this.port.postMessage(mono, [mono.buffer]);
        }
        return true;
      }
    }
    registerProcessor('km-tap', KmTap);`;

  async function installTap() {
    if (stopped) return;
    try {
      if (!ctx.audioWorklet) throw new Error('no audioWorklet');
      const url = URL.createObjectURL(new Blob([workletCode], { type: 'application/javascript' }));
      try { await ctx.audioWorklet.addModule(url); }
      catch (e) { if (!/already|registered|duplicate/i.test(String(e))) throw e; }
      URL.revokeObjectURL(url);
      if (stopped) return;
      const node = new AudioWorkletNode(ctx, 'km-tap', { numberOfInputs: 1, numberOfOutputs: 0 });
      node.port.onmessage = (e) => push(e.data);
      src.connect(node);
      tap = node; path = 'worklet';
      log('capture path: worklet @', sr, 'Hz');
    } catch (err) {
      log('worklet failed (' + err + '), falling back to scriptprocessor');
      if (stopped) return;
      const node = ctx.createScriptProcessor(4096, 2, 1);
      node.onaudioprocess = (e) => {
        const b = e.inputBuffer, n = b.length, mono = new Float32Array(n);
        for (let c = 0; c < b.numberOfChannels; c++) { const d = b.getChannelData(c); for (let i = 0; i < n; i++) mono[i] += d[i] / b.numberOfChannels; }
        push(mono);
      };
      src.connect(node);
      node.connect(ctx.destination); // output is silent (we never write outputBuffer); needed so it runs
      tap = node; path = 'scriptprocessor';
      log('capture path: scriptprocessor @', sr, 'Hz');
    }
  }

  function start() {
    if (ctx.state === 'suspended') {
      log('AudioContext suspended: click the page once to start');
      clickHandler = () => {
        ctx.resume().then(() => log('AudioContext resumed, state =', ctx.state));
        document.removeEventListener('click', clickHandler, true);
        clickHandler = null;
      };
      document.addEventListener('click', clickHandler, true);
      ctx.resume().then(() => { if (ctx.state === 'running') log('AudioContext running'); }).catch(() => {});
    }
    installTap();
  }

  function last(seconds) {
    const n = Math.min(Math.round(seconds * sr), filled);
    const out = new Float32Array(n);
    for (let i = 0; i < n; i++) out[i] = ring[(w - n + i + ring.length * 2) % ring.length];
    return out;
  }

  function wav(samples) {
    const buf = new ArrayBuffer(44 + samples.length * 2), v = new DataView(buf);
    const s = (o, t) => { for (let i = 0; i < t.length; i++) v.setUint8(o + i, t.charCodeAt(i)); };
    s(0, 'RIFF'); v.setUint32(4, 36 + samples.length * 2, true); s(8, 'WAVE'); s(12, 'fmt ');
    v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
    v.setUint32(24, sr, true); v.setUint32(28, sr * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
    s(36, 'data'); v.setUint32(40, samples.length * 2, true);
    for (let i = 0; i < samples.length; i++) {
      const x = Math.max(-1, Math.min(1, samples[i]));
      v.setInt16(44 + i * 2, x < 0 ? x * 0x8000 : x * 0x7fff, true);
    }
    return new Blob([buf], { type: 'audio/wav' });
  }

  const km = {
    get path() { return path; },
    get state() { return ctx.state; },
    dump(seconds = 5) {
      const d = last(seconds);
      let sum = 0; for (let i = 0; i < d.length; i++) sum += d[i] * d[i];
      const rms = d.length ? Math.sqrt(sum / d.length) : 0;
      log(`path=${path} ctx=${ctx.state} samples=${d.length} (${(d.length / sr).toFixed(2)}s) RMS=${rms.toFixed(4)} ${rms > 0.01 ? '(OK >0.01)' : '(SILENT/LOW <=0.01)'}`);
      if (!d.length) { log('buffer empty: is the video playing and the context running?'); return rms; }
      const a = document.createElement('a');
      a.href = URL.createObjectURL(wav(d)); a.download = `km-${Date.now()}.wav`;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 10000);
      return rms;
    },
    stop() { // disconnect tap only; src -> destination stays, audio keeps playing
      stopped = true;
      if (tap) {
        try { src.disconnect(tap); } catch (e) {}
        if (tap.port) tap.port.onmessage = null;
        if ('onaudioprocess' in tap) tap.onaudioprocess = null;
        try { tap.disconnect(); } catch (e) {}
        tap = null;
      }
      log('tap stopped; playback continues');
    },
    dispose() { km.stop(); if (clickHandler) document.removeEventListener('click', clickHandler, true); }
  };
  window.__km = km;
  start();
})();
