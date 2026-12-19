import { describe, it, expect } from 'vitest';
import { RingBuffer } from '../../src/media/ringBuffer';

const ramp = (n: number) => Float32Array.from({ length: n }, (_, i) => i);

describe('RingBuffer', () => {
  it('slices a covered range', () => {
    const r = new RingBuffer(8000, 30);
    r.write(new Float32Array(80000), 10);
    expect(r.slice(7, 9)!.length).toBe(16000);
  });
  it('returns null for data overwritten by overflow', () => {
    const r = new RingBuffer(8000, 30);
    for (let t = 1; t <= 60; t++) r.write(new Float32Array(8000), t);
    expect(r.slice(0, 1)).toBeNull();
    expect(r.slice(40, 41)!.length).toBe(8000);
  });
  it('returns null when range is in the future or empty', () => {
    const r = new RingBuffer(8000, 30);
    expect(r.slice(0, 1)).toBeNull();
    r.write(new Float32Array(8000), 1);
    expect(r.slice(0.5, 3)).toBeNull();
  });
  it('maps media time to the right samples across wraparound', () => {
    const r = new RingBuffer(10, 2); // capacity 20
    for (let k = 0; k < 5; k++) r.write(ramp(10).map((v) => v + k * 10), k + 1);
    const s = r.slice(3, 4)!; // samples 30..39
    expect(Array.from(s)).toEqual(Array.from(ramp(10).map((v) => v + 30)));
  });
  it('clears on a backwards jump of 5 s', () => {
    const r = new RingBuffer(8000, 30);
    r.write(new Float32Array(80000), 10);
    r.write(new Float32Array(800), 5);
    expect(r.slice(7, 9)).toBeNull();
    expect(r.slice(4.9, 5)!.length).toBe(800);
  });
  it('clears on a forward jump', () => {
    const r = new RingBuffer(8000, 30);
    r.write(new Float32Array(8000), 1);
    r.write(new Float32Array(128), 20);
    expect(r.slice(0, 1)).toBeNull();
  });
  it('ignores writes whose media time does not advance (paused)', () => {
    const r = new RingBuffer(8000, 30);
    r.write(Float32Array.from({ length: 80000 }, (_, i) => i + 1), 10);
    for (let k = 0; k < 40; k++) r.write(new Float32Array(8000), 10);
    const s = r.slice(7, 9)!;
    expect(s.length).toBe(16000);
    expect(s[0]).toBe(56001);
  });
  it('clear() empties', () => {
    const r = new RingBuffer(8000, 30);
    r.write(new Float32Array(8000), 1);
    r.clear();
    expect(r.slice(0, 1)).toBeNull();
  });
  it('reports the buffered range and clamps slices to it', () => {
    const r = new RingBuffer(10, 2); // capacity 20 samples = 2 s
    expect(r.bufferedStart).toBeNull();
    expect(r.bufferedEnd).toBeNull();
    expect(r.sliceClamped(0, 1)).toBeNull();
    r.write(ramp(10), 1);
    expect(r.bufferedStart).toBeCloseTo(0);
    expect(r.bufferedEnd).toBe(1);
    for (let k = 1; k < 5; k++) r.write(ramp(10).map((v) => v + k * 10), k + 1);
    expect(r.bufferedStart).toBeCloseTo(3); // oldest 2 s kept
    expect(r.bufferedEnd).toBe(5);
    expect(r.slice(2, 6)).toBeNull();
    const c = r.sliceClamped(2, 6)!;
    expect(c.length).toBe(20);
    expect(c[0]).toBe(30);
    expect(r.sliceClamped(6, 8)).toBeNull(); // entirely in the future
  });
});
