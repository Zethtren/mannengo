import type { Cue } from '../shared/types';

const byStart = (a: Cue, b: Cue) => a.start - b.start;

export class CueStore {
  /** seconds, applied on read: a cue is active when start <= t - offset < end */
  offset = 0;
  private cues: Cue[];
  private listeners = new Set<() => void>();

  constructor(cues: Cue[] = []) {
    this.cues = [...cues].sort(byStart);
  }

  set(cues: Cue[]): void {
    this.cues = [...cues].sort(byStart);
    this.emit();
  }

  /**
   * For DOM sites: same text overlapping/adjacent in time extends end instead of duplicating.
   * Returns the stored cue so a live caption source can later close its `end` in place.
   */
  push(cue: Cue): Cue {
    for (let i = this.cues.length - 1; i >= 0 && i >= this.cues.length - 8; i--) {
      const c = this.cues[i];
      if (c.text === cue.text && cue.start <= c.end && cue.end >= c.start) {
        c.start = Math.min(c.start, cue.start);
        c.end = Math.max(c.end, cue.end);
        this.emit();
        return c;
      }
    }
    const stored = { ...cue };
    this.cues.push(stored);
    this.cues.sort(byStart);
    this.emit();
    return stored;
  }

  get size(): number { return this.cues.length; }

  clear(): void {
    this.cues = [];
    this.emit();
  }

  at(t: number): Cue | null {
    const x = t - this.offset;
    let best: Cue | null = null;
    for (const c of this.cues) {
      if (c.start > x) break;
      if (x < c.end) best = c;
    }
    return best;
  }

  context(cue: Cue, n: number): { before: Cue[]; after: Cue[] } {
    let i = this.cues.indexOf(cue);
    if (i < 0) i = this.cues.findIndex((c) => c.start === cue.start && c.text === cue.text);
    if (i < 0) return { before: [], after: [] };
    return {
      before: this.cues.slice(Math.max(0, i - n), i),
      after: this.cues.slice(i + 1, i + 1 + n),
    };
  }

  onChange(cb: () => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  private emit(): void {
    for (const cb of [...this.listeners]) cb();
  }
}
