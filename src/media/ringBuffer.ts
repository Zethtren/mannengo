/** Rolling mono audio buffer addressed by media time (video.currentTime). */
interface Segment { start: number; end: number; t0: number; t1: number } // absolute sample idx [start,end), media time

const EPS = 1e-6;
const SEEK_JUMP_SECONDS = 1;

export class RingBuffer {
  private readonly buf: Float32Array;
  private total = 0;              // absolute count of samples ever written since last clear
  private segs: Segment[] = [];

  constructor(private readonly sampleRate: number, seconds: number) {
    this.buf = new Float32Array(Math.max(1, Math.round(sampleRate * seconds)));
  }

  /** `endTime` = media time of the last sample in `samples`. */
  write(samples: Float32Array, endTime: number): void {
    const n = samples.length;
    if (n === 0) return;
    const dur = n / this.sampleRate;
    const last = this.segs[this.segs.length - 1];
    // True overlap (media time did not advance): drop, so repeated audio cannot evict real audio.
    if (last && endTime <= last.t1 + 1e-9 && last.t1 - endTime <= SEEK_JUMP_SECONDS) return;
    if (last && Math.abs(endTime - (last.t1 + dur)) > SEEK_JUMP_SECONDS) this.clear();
    const prev = this.segs[this.segs.length - 1];

    const cap = this.buf.length;
    const src = n > cap ? samples.subarray(n - cap) : samples;
    let w = (this.total + (n - src.length)) % cap;
    const first = Math.min(src.length, cap - w);
    this.buf.set(src.subarray(0, first), w);
    if (first < src.length) this.buf.set(src.subarray(first), 0);

    const t0 = prev && endTime > prev.t1 ? prev.t1 : endTime - dur;
    this.segs.push({ start: this.total, end: this.total + n, t0, t1: endTime });
    this.total += n;

    const oldest = this.total - cap;
    while (this.segs.length > 1 && this.segs[0].end <= oldest) this.segs.shift();
  }

  /** Samples covering media time [from,to], or null if not fully buffered. */
  slice(from: number, to: number): Float32Array | null {
    if (!(to > from) || this.segs.length === 0) return null;
    const a = this.indexAt(from), b = this.indexAt(to);
    if (a === null || b === null) return null;
    const s = Math.round(a), e = Math.round(b);
    if (e <= s) return null;
    const out = new Float32Array(e - s), cap = this.buf.length;
    for (let i = 0; i < out.length; i++) out[i] = this.buf[(s + i) % cap];
    return out;
  }

  /** Media time of the oldest sample still held, or null when empty. */
  get bufferedStart(): number | null {
    const oldest = Math.max(0, this.total - this.buf.length);
    for (const g of this.segs) {
      if (g.end <= oldest) continue;
      if (g.start >= oldest) return g.t0;
      return g.t0 + ((oldest - g.start) / (g.end - g.start)) * (g.t1 - g.t0);
    }
    return null;
  }

  /** Media time of the newest sample, or null when empty. */
  get bufferedEnd(): number | null {
    return this.segs.length ? this.segs[this.segs.length - 1].t1 : null;
  }

  /** Like slice(), but clamped to what is buffered; null if less than `minSeconds` overlaps. */
  sliceClamped(from: number, to: number, minSeconds = 0.1): Float32Array | null {
    const a = this.bufferedStart, b = this.bufferedEnd;
    if (a === null || b === null) return null;
    const f = Math.max(from, a + 1e-4), t = Math.min(to, b);
    return t - f >= minSeconds ? this.slice(f, t) : null;
  }

  clear(): void {
    this.total = 0;
    this.segs = [];
  }

  private indexAt(t: number): number | null {
    const oldest = this.total - this.buf.length;
    for (const g of this.segs) {
      if (t < g.t0 - EPS || t > g.t1 + EPS) continue;
      const span = g.t1 - g.t0;
      const idx = g.start + (span > 0 ? ((t - g.t0) / span) * (g.end - g.start) : 0);
      if (idx < Math.max(0, oldest) - EPS || idx > this.total + EPS) return null;
      return idx;
    }
    return null;
  }
}
