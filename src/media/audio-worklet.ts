// Runs in AudioWorkletGlobalScope (built as iife -> dist/audio-worklet.js). Posts mono chunks to the main thread.
declare class AudioWorkletProcessor { readonly port: MessagePort; constructor(); }
declare function registerProcessor(name: string, ctor: new () => AudioWorkletProcessor): void;

class MannengoTap extends AudioWorkletProcessor {
  process(inputs: Float32Array[][]): boolean {
    const ch = inputs[0];
    if (ch && ch.length) {
      const n = ch[0].length, mono = new Float32Array(n);
      for (let c = 0; c < ch.length; c++) for (let i = 0; i < n; i++) mono[i] += ch[c][i] / ch.length;
      this.port.postMessage(mono, [mono.buffer]);
    }
    return true;
  }
}
registerProcessor('km-tap', MannengoTap);
