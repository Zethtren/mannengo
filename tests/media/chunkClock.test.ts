import { describe, it, expect } from 'vitest';
import { ChunkClock } from '../../src/media/chunkClock';
import { RingBuffer } from '../../src/media/ringBuffer';

describe('ChunkClock', () => {
  it('keeps every 128-sample chunk although currentTime updates only every 16 ms', () => {
    const sr = 48000, n = 128, chunks = 100;
    const clock = new ChunkClock(), ring = new RingBuffer(sr, 30);
    const input = Float32Array.from({ length: n * chunks }, (_, i) => i + 1);
    for (let k = 0; k < chunks; k++) {
      const audioTime = (k + 1) * n / sr;
      const currentTime = Math.floor(audioTime / 0.016) * 0.016; // stale, coarse
      ring.write(input.subarray(k * n, (k + 1) * n), clock.next(n, sr, currentTime));
    }
    const got = ring.slice(0.01, 0.2)!;
    expect(got).not.toBeNull();
    // contiguous run of the input (no gaps/duplicates), within one chunk of the nominal start
    for (let i = 1; i < got.length; i++) expect(got[i]).toBe(got[i - 1] + 1);
    expect(Math.abs(got[0] - 1 - 0.01 * sr)).toBeLessThanOrEqual(n);
  });
  it('resyncs to currentTime after a seek', () => {
    const c = new ClockProbe();
    expect(c.next(128, 48000, 5)).toBe(5);
    expect(c.next(128, 48000, 90)).toBe(90);
  });
});
class ClockProbe extends ChunkClock {}
