import { describe, it, expect, vi } from 'vitest';
import { CueStore } from '../../src/subtitles/cueStore';
const mk = (n: number) => Array.from({ length: n }, (_, i) => ({ start: i * 10, end: i * 10 + 5, text: `c${i}` }));
describe('CueStore', () => {
  const cues = [{ start: 1, end: 2, text: 'a' }, { start: 62.5, end: 64, text: 'b' }];
  it('at()', () => {
    const s = new CueStore(cues);
    expect(s.at(63)?.text).toBe('b');
    expect(s.at(64.5)).toBeNull();
  });
  it('offset applied on read', () => {
    const s = new CueStore(cues); s.offset = 1;
    expect(s.at(63.6)?.text).toBe('b');
  });
  it('overlap picks latest start', () => {
    const s = new CueStore([{ start: 0, end: 10, text: 'x' }, { start: 5, end: 8, text: 'y' }]);
    expect(s.at(6)?.text).toBe('y');
    expect(s.at(9)?.text).toBe('x');
  });
  it('context', () => {
    const c = mk(10); const s = new CueStore(c);
    const r = s.context(c[5], 3);
    expect(r.before).toEqual(c.slice(2, 5));
    expect(r.after).toEqual(c.slice(6, 9));
    expect(s.context(c[0], 3).before).toEqual([]);
    expect(s.context({ ...c[9] }, 3).after).toEqual([]);
    expect(s.context({ ...c[9] }, 3).before).toEqual(c.slice(6, 9));
  });
  it('push extends overlapping identical text, else appends', () => {
    const s = new CueStore();
    s.push({ start: 1, end: 2, text: 'a' });
    s.push({ start: 1.5, end: 3, text: 'a' });
    s.push({ start: 3.5, end: 4, text: 'b' });
    expect(s.context({ start: 3.5, end: 4, text: 'b' }, 3).before).toEqual([{ start: 1, end: 3, text: 'a' }]);
  });
  it('onChange fires and unsubscribes', () => {
    const s = new CueStore(); const cb = vi.fn(); const off = s.onChange(cb);
    s.push({ start: 0, end: 1, text: 'a' }); s.set([]); s.clear();
    expect(cb).toHaveBeenCalledTimes(3);
    off(); s.clear(); expect(cb).toHaveBeenCalledTimes(3);
  });
});
