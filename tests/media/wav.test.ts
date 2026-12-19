import { describe, it, expect } from 'vitest';
import { encodeWav } from '../../src/media/wav';

const bytes = (b64: string) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
const str = (u: Uint8Array, o: number, n: number) => String.fromCharCode(...u.slice(o, o + n));

describe('encodeWav', () => {
  it('writes a 22050 Hz mono 16-bit header; 1 s @44100 -> 44+44100 bytes', () => {
    const m = encodeWav(new Float32Array(44100), 44100);
    expect(m.mime).toBe('audio/wav');
    expect(m.base64.startsWith('data:')).toBe(false);
    const u = bytes(m.base64), v = new DataView(u.buffer);
    expect(u.length).toBe(44 + 44100);
    expect(str(u, 0, 4)).toBe('RIFF');
    expect(str(u, 8, 4)).toBe('WAVE');
    expect(v.getUint16(22, true)).toBe(1);
    expect(v.getUint32(24, true)).toBe(22050);
    expect(v.getUint16(34, true)).toBe(16);
    expect(v.getUint32(40, true)).toBe(44100);
    expect(v.getUint32(4, true)).toBe(u.length - 8);
  });
  it('encodes and clamps samples; resampling preserves a constant', () => {
    const u = bytes(encodeWav(new Float32Array(100).fill(2), 22050).base64);
    expect(new DataView(u.buffer).getInt16(44, true)).toBe(32767);
    const n = bytes(encodeWav(new Float32Array(100).fill(-0.5), 44100).base64);
    expect(new DataView(n.buffer).getInt16(44 + 10, true)).toBe(-16384);
  });
  it('handles empty input', () => {
    expect(bytes(encodeWav(new Float32Array(0), 48000).base64).length).toBe(44);
  });
});
