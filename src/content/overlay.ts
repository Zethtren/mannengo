import type { Cue } from '../shared/types';
import type { Settings } from '../shared/settings';

/** Our own subtitle line, rendered inside the shadow root so it is scannable and selectable. */
export class Overlay {
  readonly element: HTMLElement;
  readonly root: ShadowRoot;
  cue: Cue | null = null;
  private readonly line: HTMLElement;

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
  }

  show(cue: Cue | null): void {
    this.cue = cue;
    this.line.textContent = cue ? cue.text : '';
    this.element.hidden = !cue || !cue.text;
  }
}
