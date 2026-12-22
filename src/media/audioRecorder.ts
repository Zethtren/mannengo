import browser from 'webextension-polyfill';
import type { MediaBlob } from '../shared/types';
import { RingBuffer } from './ringBuffer';
import { encodeWav } from './wav';
import { ChunkClock } from './chunkClock';

const RING_SECONDS = 30;
const WORKLET_NAME = 'km-tap';
const log = (...a: unknown[]) => console.log('[mannengo]', ...a);

interface Tapped extends HTMLVideoElement { __kmCtx?: AudioContext; __kmSrc?: MediaElementAudioSourceNode }

const WORKLET_SOURCE = `
class MannengoTap extends AudioWorkletProcessor {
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
registerProcessor('${WORKLET_NAME}', MannengoTap);`;

/**
 * Taps a <video> via Web Audio into a 30 s ring buffer. Create lazily on a user gesture
 * (AudioContext autoplay policy). source -> destination is always connected so playback is never lost.
 */
export class AudioRecorder {
  private tap: AudioNode | null = null;
  private disposed = false;
  private readonly clock = new ChunkClock();
  private path: 'worklet' | 'scriptprocessor' | 'none' = 'none';

  private constructor(
    private readonly video: Tapped,
    private readonly ctx: AudioContext,
    private readonly src: MediaElementAudioSourceNode,
    private readonly ring: RingBuffer,
  ) {}

  /** Must be called from inside a user-gesture handler (keydown/click), or the AudioContext cannot start. */
  static async create(video: HTMLVideoElement): Promise<AudioRecorder | null> {
    let created: AudioContext | undefined;
    try {
      const v = video as Tapped;
      let ctx = v.__kmCtx, src = v.__kmSrc;
      if (!ctx || ctx.state === 'closed' || !src) {
        const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        ctx = created = new Ctor();
        src = undefined;
      }
      if (ctx.state !== 'running') {
        await Promise.race([ctx.resume().catch(() => {}), new Promise((r) => setTimeout(r, 1000))]);
      }
      if (ctx.state !== 'running') {
        // Capturing the element with a suspended context would silence playback, so don't.
        log('AudioContext not running (needs a user gesture); audio capture skipped');
        created?.close().catch(() => {});
        return null;
      }
      if (!src) {
        // A media element can only ever get one source node, so it is stored on the element and reused.
        src = ctx.createMediaElementSource(v);
        src.connect(ctx.destination);
        v.__kmCtx = ctx; v.__kmSrc = src;
      }
      const rec = new AudioRecorder(v, ctx, src, new RingBuffer(ctx.sampleRate, RING_SECONDS));
      await rec.installTap();
      return rec;
    } catch (err) {
      log('audio capture unavailable:', err);
      // Never close a context that owns the element's source node: that would silence playback for good.
      if (created && !(video as Tapped).__kmSrc) created.close().catch(() => {});
      return null;
    }
  }

  /** WAV for media time [from,to]: undefined unless fully buffered, or (clamp) whatever overlaps. */
  clip(from: number, to: number, clamp = false): MediaBlob | undefined {
    const s = clamp ? this.ring.sliceClamped(from, to) : this.ring.slice(from, to);
    return s ? encodeWav(s, this.ctx.sampleRate) : undefined;
  }

  /** Media time up to which audio has been captured (null: nothing yet). */
  get bufferedEnd(): number | null { return this.ring.bufferedEnd; }

  dispose(): void {
    this.disposed = true;
    const tap = this.tap;
    if (tap) {
      try { this.src.disconnect(tap); } catch { /* already disconnected */ }
      const w = tap as Partial<AudioWorkletNode> & Partial<ScriptProcessorNode>;
      if (w.port) w.port.onmessage = null;
      if ('onaudioprocess' in tap) (tap as ScriptProcessorNode).onaudioprocess = null;
      try { tap.disconnect(); } catch { /* ignore */ }
      this.tap = null;
    }
    this.ring.clear();
    log('audio tap disposed; playback continues');
  }

  private push(mono: Float32Array): void {
    const v = this.video;
    if (v.paused || v.ended || v.seeking) return;
    this.ring.write(mono, this.clock.next(mono.length, this.ctx.sampleRate, v.currentTime));
  }

  private async installTap(): Promise<void> {
    try {
      if (!this.ctx.audioWorklet) throw new Error('no audioWorklet');
      await this.loadWorklet();
      if (this.disposed) return;
      const node = new AudioWorkletNode(this.ctx, WORKLET_NAME, { numberOfInputs: 1, numberOfOutputs: 0 });
      node.port.onmessage = (e: MessageEvent<Float32Array>) => this.push(e.data);
      this.src.connect(node);
      this.tap = node; this.path = 'worklet';
      log('audio capture path: worklet @', this.ctx.sampleRate, 'Hz');
    } catch (err) {
      log(`audio worklet failed (${err}), falling back to ScriptProcessorNode`);
      if (this.disposed) return;
      const node = this.ctx.createScriptProcessor(4096, 2, 1);
      node.onaudioprocess = (e) => {
        const b = e.inputBuffer, n = b.length, mono = new Float32Array(n);
        for (let c = 0; c < b.numberOfChannels; c++) {
          const d = b.getChannelData(c);
          for (let i = 0; i < n; i++) mono[i] += d[i] / b.numberOfChannels;
        }
        this.push(mono);
      };
      this.src.connect(node);
      node.connect(this.ctx.destination); // silent output (outputBuffer untouched); required for the node to run
      this.tap = node; this.path = 'scriptprocessor';
      log('audio capture path: scriptprocessor @', this.ctx.sampleRate, 'Hz');
    }
  }

  private async loadWorklet(): Promise<void> {
    const worklet = this.ctx.audioWorklet;
    try {
      await worklet.addModule(browser.runtime.getURL('audio-worklet.js'));
    } catch (err) {
      if (/already|registered|duplicate/i.test(String(err))) return;
      log(`worklet via extension URL failed (${err}), trying Blob URL`);
      const url = URL.createObjectURL(new Blob([WORKLET_SOURCE], { type: 'application/javascript' }));
      try { await worklet.addModule(url); }
      catch (e2) { if (!/already|registered|duplicate/i.test(String(e2))) throw e2; }
      finally { URL.revokeObjectURL(url); }
    }
  }

  get capturePath(): string { return this.path; }
}
