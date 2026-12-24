import type { Cue, Ruby, Segment } from '../shared/types';
import type { Settings } from '../shared/settings';
import { reuseReadings } from '../subtitles/inlineFurigana';

/** Our own subtitle line, rendered inside the shadow root so it is scannable and selectable. */
export class Overlay {
  readonly element: HTMLElement;
  readonly root: ShadowRoot;
  cue: Cue | null = null;
  private readonly line: HTMLElement;
  private furigana: Settings['furigana'] = 'off';
  private segments: Segment[] = [];
  private fromFile: Map<string, string> = new Map();
  private previous: { cue: Cue; segments: Segment[]; fromFile: Map<string, string> } | null = null;

  constructor(root: ShadowRoot, settings: Settings) {
    this.root = root;
    this.element = document.createElement('div');
    this.element.className = 'km-overlay';
    this.element.dataset.kmOverlay = '';
    this.line = document.createElement('div');
    this.line.className = 'km-overlay-line';
    this.element.appendChild(this.line);
    this.applySettings(settings);
    this.element.hidden = true;
    root.appendChild(this.element);
  }

  applySettings(settings: Settings): void {
    this.element.style.setProperty('--km-sub-size', `${settings.subtitle.fontSizePx}px`);
    this.element.style.setProperty('--km-sub-bottom', `${settings.subtitle.bottomPct}%`);
    if (settings.furigana !== this.furigana) { this.furigana = settings.furigana; this.draw(); }
  }

  show(cue: Cue | null): void {
    if (this.cue && this.cue !== cue) this.previous = { cue: this.cue, segments: this.segments, fromFile: this.fromFile };
    this.cue = cue;
    this.segments = [];
    this.draw();
    this.element.hidden = !cue || !cue.text;
  }

  /** Show `cue` again if it was the line just before this one, with the furigana it had. */
  bringBack(cue: Cue): void {
    const old = this.previous;
    if (cue === this.cue || old?.cue !== cue) return;
    this.show(cue);
    this.setSegments(cue, old.segments, old.fromFile);
  }

  /** The words of `cue`, once known, and readings its file gives elsewhere: shown when furigana is 'all'. */
  setSegments(cue: Cue, segments: Segment[], fromFile: Map<string, string> = new Map()): void {
    if (cue !== this.cue) return;
    this.segments = segments;
    this.fromFile = fromFile;
    if (this.furigana === 'all') this.draw();
  }

  private rubies(): Ruby[] {
    if (this.furigana === 'off') return [];
    const provided = this.cue?.ruby ?? [];
    if (this.furigana === 'provided') return provided;
    // Best first: written on this line, written elsewhere in the file, then the dictionaries.
    const out = [...provided];
    const rest = [...reuseReadings(this.cue?.text ?? '', this.fromFile, this.segments), ...this.segments.flatMap((s) => s.ruby ?? [])];
    for (const r of rest) if (!out.some((p) => p.start < r.end && r.start < p.end)) out.push(r);
    return out.sort((a, b) => a.start - b.start);
  }

  private draw(): void {
    const text = this.cue?.text ?? '';
    this.line.textContent = '';
    let at = 0;
    for (const r of this.rubies()) {
      const ruby = document.createElement('ruby');
      const rt = document.createElement('rt');
      rt.textContent = r.reading;
      ruby.append(text.slice(r.start, r.end), rt);
      this.line.append(text.slice(at, r.start), ruby);
      at = r.end;
    }
    this.line.append(text.slice(at));
  }
}
