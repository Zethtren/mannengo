/*
 * Copyright (C) 2024-2026  Yomitan Authors
 * Copyright (C) 2026  Mannengo contributors (modified from Yomitan, 2026)
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
// Popup structure (headword + furigana, pitch graph, sense list) modelled on Yomitan's display
// (GPL-3.0, github.com/yomidevs/yomitan: ext/js/display/display-generator.js). The pitch graph is
// adapted from ext/js/display/pronunciation-generator.js#createPronunciationGraph and
// ext/js/language/ja/japanese.js (isMoraPitchHigh, getKanaMorae, getPitchCategory).
import { dock, type Placement } from './dock';
import { send } from '../shared/messaging';
import { UserFacingError, type DictEntry, type LookupResult } from '../shared/types';
import { distributeFurigana, isKana, toHira } from './furigana';
import { freqBand, tagLabel } from './tagLabels';

const KANA_ONLY = /^[ぁ-ゖゝゞァ-ヺー-ヾ]+$/;
const HAS_NON_KANA = /[^ぁ-ゖゝゞァ-ヺー-ヾ]/;
const USUALLY_KANA = 'word usually written using kana alone';

/**
 * The subtitle had kana but this entry is a kanji word (matched through its reading). Say whether
 * that's a normal way to write it, or whether the kanji word is probably a different word that
 * merely sounds the same (e.g. ぼうと → 暴徒 "rioters").
 */
export function kanaUsage(e: DictEntry, matchedText: string): { text: string; title: string; warn: boolean } | null {
  if (!KANA_ONLY.test(matchedText) || !HAS_NON_KANA.test(e.headword)) return null;
  const uk = e.senses[0]?.misc.includes(USUALLY_KANA) ?? false;
  // JPDB's kana rank is mostly how often that kana *string* occurs, so only trust it when the
  // kana spelling outranks the kanji one (成る/なる); otherwise just say how it's normally written.
  const kanaOk = uk || (e.kanaFreq !== undefined && e.freq !== undefined && e.kanaFreq <= e.freq);
  return kanaOk
    ? { text: 'usually written in kana', title: `Often written in kana as well as ${e.headword}.`, warn: false }
    : {
        text: `normally written ${e.headword}`,
        title: `The subtitle has it in kana; it's normally written ${e.headword}. If the meaning doesn't fit, it's probably a different word that sounds the same.`,
        warn: true,
      };
}

export interface PopupHandlers {
  /** `result` is the LookupResult the entry came from (its other entries go to the AI too). */
  onAdd(entry: DictEntry, matchedText: string, result?: LookupResult): Promise<void>;
  existingCount(word: string): Promise<number>;
  /** What the button says afterwards, when adding doesn't put the card in Anki yet. */
  addedLabel?: string;
}

const GAP = 6;
const SVG_NS = 'http://www.w3.org/2000/svg';
const SMALL_KANA = new Set('ぁぃぅぇぉゃゅょゎァィゥェォャュョヮ');

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

// --- Japanese helpers (from Yomitan japanese.js) ---------------------------------------------

export function kanaMorae(text: string): string[] {
  const morae: string[] = [];
  for (const c of text) {
    if (SMALL_KANA.has(c) && morae.length > 0) morae[morae.length - 1] += c;
    else morae.push(c);
  }
  return morae;
}

export function isMoraPitchHigh(i: number, downstep: number): boolean {
  switch (downstep) {
    case 0: return i > 0;
    case 1: return i < 1;
    default: return i > 0 && i < downstep;
  }
}

export type PitchClass = 'heiban' | 'atamadaka' | 'nakadaka' | 'odaka';
export function pitchClass(downstep: number, moraCount: number): PitchClass {
  if (downstep === 0) return 'heiban';
  if (downstep === 1) return 'atamadaka';
  return downstep >= moraCount ? 'odaka' : 'nakadaka';
}

function pitchGraph(morae: string[], downstep: number): SVGSVGElement {
  const n = morae.length;
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('class', 'km-pitch-graph');
  svg.setAttribute('viewBox', `0 0 ${50 * (n + 1)} 100`);
  svg.setAttribute('focusable', 'false');
  svg.setAttribute('aria-hidden', 'true');
  const line = document.createElementNS(SVG_NS, 'path');
  const tail = document.createElementNS(SVG_NS, 'path');
  svg.append(line, tail);
  const pts: string[] = [];
  for (let i = 0; i < n; i++) {
    const high = isMoraPitchHigh(i, downstep);
    const x = i * 50 + 25, y = high ? 25 : 75;
    const dot = document.createElementNS(SVG_NS, 'circle');
    dot.setAttribute('class', high && !isMoraPitchHigh(i + 1, downstep) ? 'km-pitch-dot km-pitch-downstep' : 'km-pitch-dot');
    dot.setAttribute('cx', String(x)); dot.setAttribute('cy', String(y)); dot.setAttribute('r', '13');
    svg.appendChild(dot);
    pts.push(`${x} ${y}`);
  }
  line.setAttribute('class', 'km-pitch-line');
  line.setAttribute('d', `M${pts.join(' L')}`);
  // Tail to the following particle (hollow triangle in Yomitan; a hollow dot here).
  const x = n * 50 + 25, y = isMoraPitchHigh(n, downstep) ? 25 : 75;
  tail.setAttribute('class', 'km-pitch-line km-pitch-tail');
  tail.setAttribute('d', `M${pts[n - 1]} L${x} ${y}`);
  const after = document.createElementNS(SVG_NS, 'circle');
  after.setAttribute('class', 'km-pitch-particle');
  after.setAttribute('cx', String(x)); after.setAttribute('cy', String(y)); after.setAttribute('r', '11');
  svg.appendChild(after);
  return svg;
}

/** Headword with <ruby> over each kanji part; kana stay bare. */
export function furigana(headword: string, reading: string): DocumentFragment {
  const frag = document.createDocumentFragment();
  if (!reading || toHira(headword) === toHira(reading) || [...headword].every(isKana)) {
    frag.append(headword);
    return frag;
  }
  for (const s of distributeFurigana(headword, reading)) {
    if (!s.reading || [...s.text].every(isKana)) { frag.append(s.text); continue; }
    const ruby = el('ruby');
    ruby.append(s.text, el('rt', undefined, s.reading));
    frag.append(ruby);
  }
  return frag;
}

// --- Popup -----------------------------------------------------------------------------------

export class Popup {
  private element: HTMLElement | null = null;
  /** Highlight over the looked-up word in the subtitle (Yomitan-style), so the boundary is visible. */
  private mark: HTMLElement | null = null;
  private generation = 0;
  /**
   * Called after the popup closes (wire to `scanner.reset()` so re-hovering reopens it).
   * `outsideClick` is the page mousedown that dismissed it, if any.
   */
  onClose: ((outsideClick?: MouseEvent) => void) | null = null;

  private placement: Placement = 'floating';

  constructor(private readonly root: ShadowRoot) {}

  setPlacement(placement: Placement): void { this.placement = placement; }

  isOpen(): boolean { return this.element !== null; }

  open(results: LookupResult[], anchor: DOMRect, handlers: PopupHandlers): void {
    this.teardown(); // replacing content is not a close: don't fire onClose
    const gen = ++this.generation;
    const popup = el('div', 'km-popup');
    popup.setAttribute('role', 'dialog');
    popup.setAttribute('aria-label', 'Dictionary lookup');

    const seen = new Set<number>();
    for (const r of results) {
      for (const entry of r.entries) {
        if (seen.has(entry.id)) continue;
        seen.add(entry.id);
        popup.appendChild(this.renderEntry(entry, r, handlers, gen));
      }
    }
    if (!seen.size) return; // nothing to show: never open an empty popup

    this.element = popup;
    this.mark = el('div', 'km-mark');
    this.root.appendChild(this.mark);
    this.root.appendChild(popup);
    this.root.host.toggleAttribute('data-lookup', true); // the iPhone app reads this
    this.placeMark(this.mark, anchor);
    this.position(popup, anchor);
    document.addEventListener('keydown', this.onKeyDown, true);
    if (this.placement === 'auto') window.addEventListener('resize', this.onResize);
    document.addEventListener('mousedown', this.onDocMouseDown, true);
    this.root.addEventListener('mousedown', this.onRootMouseDown as EventListener);
  }

  close(outsideClick?: MouseEvent): void {
    if (!this.teardown()) return;
    this.onClose?.(outsideClick);
  }

  /** Remove the popup and its listeners; returns whether one was open. */
  private teardown(): boolean {
    if (!this.element) return false;
    this.generation++;
    this.element.remove();
    this.element = null;
    this.root.host.toggleAttribute('data-lookup', false);
    this.mark?.remove();
    this.mark = null;
    document.removeEventListener('keydown', this.onKeyDown, true);
    window.removeEventListener('resize', this.onResize);
    document.removeEventListener('mousedown', this.onDocMouseDown, true);
    this.root.removeEventListener('mousedown', this.onRootMouseDown as EventListener);
    return true;
  }

  /** The phone was turned: the place and the marked word no longer fit. */
  private readonly onResize = () => this.close();

  private readonly onKeyDown = (e: KeyboardEvent) => { if (e.key === 'Escape') this.close(); };

  // From outside our shadow tree the target is retargeted to the host; anything else is outside.
  // (Open-root environments expose the inner target/path instead; accept that too.)
  private readonly onDocMouseDown = (e: MouseEvent) => {
    if (e.target === this.root.host || (this.element && e.composedPath().includes(this.element))) return;
    this.close(e);
  };

  // Inside the shadow tree we can see the real path (works for closed roots too).
  private readonly onRootMouseDown = (e: MouseEvent) => {
    if (this.element && !e.composedPath().includes(this.element)) this.close();
  };

  private placeMark(mark: HTMLElement, anchor: DOMRect): void {
    const bounds = this.root.host.getBoundingClientRect();
    mark.style.left = `${anchor.left - bounds.left}px`;
    mark.style.top = `${anchor.top - bounds.top}px`;
    mark.style.width = `${anchor.width}px`;
    mark.style.height = `${anchor.height}px`;
  }

  private position(popup: HTMLElement, anchor: DOMRect): void {
    const bounds = this.root.host.getBoundingClientRect();
    const line = this.root.querySelector('.km-overlay')?.getBoundingClientRect();
    const bar = (this.root.host as HTMLElement).dataset.roomBelow; // set by the iPhone app
    const docked = dock(this.placement, bounds, { width: window.innerWidth, height: window.innerHeight }, line?.top,
      bar === undefined ? undefined : { subtitlesBottom: line?.bottom ?? 0, bar: Number(bar) });
    if (docked) {
      popup.classList.add('km-docked');
      for (const side of ['left', 'top', 'width', 'height'] as const) popup.style[side] = `${docked[side]}px`;
      return;
    }
    const box = popup.getBoundingClientRect();
    const w = box.width, h = box.height;
    const maxX = Math.max(0, bounds.width - w);
    const left = Math.min(Math.max(0, anchor.left - bounds.left), maxX);
    let top = anchor.bottom - bounds.top + GAP;
    if (top + h > bounds.height) top = Math.max(0, anchor.top - bounds.top - GAP - h); // flip above
    popup.style.left = `${left}px`;
    popup.style.top = `${top}px`;
  }

  private renderEntry(entry: DictEntry, result: LookupResult, handlers: PopupHandlers, gen: number): HTMLElement {
    const article = el('article', 'km-entry');

    const head = el('header', 'km-head');
    const word = el('span', 'km-headword');
    word.lang = 'ja';
    word.appendChild(furigana(entry.headword, entry.reading));
    head.appendChild(word);

    const badge = el('span', 'km-badge');
    badge.hidden = true;
    head.appendChild(badge);

    const add = el('button', 'km-add', 'Add to Anki');
    add.type = 'button';
    head.appendChild(add);
    article.appendChild(head);

    const tags = el('div', 'km-tags');
    if (entry.common) tags.appendChild(el('span', 'km-tag km-tag-common', 'common'));
    if (entry.freq !== undefined) {
      const freq = el('span', 'km-tag km-tag-freq', `#${entry.freq.toLocaleString('en-US')} · ${freqBand(entry.freq)}`);
      freq.title = `JPDB frequency rank: the ${entry.freq.toLocaleString('en-US')}th most common word in anime, dramas, novels and games (lower = more common)`;
      tags.appendChild(freq);
    }
    const kanaNote = kanaUsage(entry, result.matchedText);
    if (kanaNote) {
      const t = el('span', `km-tag km-tag-kana${kanaNote.warn ? ' km-tag-warn' : ''}`, kanaNote.text);
      t.title = kanaNote.title;
      tags.appendChild(t);
    }
    if (result.reasons.length) tags.appendChild(el('span', 'km-tag km-reasons', result.reasons.map((r) => `« ${r}`).join(' ')));
    if (tags.childElementCount) article.appendChild(tags);

    if (entry.pitch.length && entry.reading) {
      const morae = kanaMorae(entry.reading);
      const pitch = el('div', 'km-pitch');
      for (const d of entry.pitch) {
        const item = el('span', `km-pitch-item km-pitch-${pitchClass(d, morae.length)}`);
        item.title = pitchClass(d, morae.length);
        item.appendChild(pitchGraph(morae, d));
        item.appendChild(el('span', 'km-pitch-num', `[${d}]`));
        pitch.appendChild(item);
      }
      article.appendChild(pitch);
    }

    const en = el('section', 'km-section km-en');
    en.appendChild(el('h3', 'km-section-title', 'EN'));
    // Tags every sense shares are shown once above the list; each sense shows only its own extras.
    const shared = (pick: (s: DictEntry['senses'][number]) => string[]) =>
      entry.senses.length > 1 ? pick(entry.senses[0]).filter((t) => entry.senses.every((s) => pick(s).includes(t))) : [];
    const sharedPos = shared((s) => s.pos), sharedMisc = shared((s) => s.misc);
    const tag = (cls: string, desc: string) => { const t = el('span', cls, tagLabel(desc)); t.title = desc; return t; };
    if (sharedPos.length || sharedMisc.length) {
      const row = el('div', 'km-sense-shared');
      for (const p of sharedPos) row.appendChild(tag('km-pos', p));
      for (const m of sharedMisc) row.appendChild(tag('km-misc', m));
      en.appendChild(row);
    }
    const ol = el('ol', 'km-senses');
    for (const sense of entry.senses) {
      const li = el('li', 'km-sense');
      for (const pos of sense.pos) if (!sharedPos.includes(pos)) li.appendChild(tag('km-pos', pos));
      for (const m of sense.misc) if (!sharedMisc.includes(m)) li.appendChild(tag('km-misc', m));
      li.appendChild(el('span', 'km-gloss', sense.glosses.join('; ')));
      ol.appendChild(li);
    }
    en.appendChild(ol);
    article.appendChild(en);

    if (entry.definitionsJa.length) {
      const ja = el('section', 'km-section km-ja');
      ja.lang = 'ja';
      ja.appendChild(el('h3', 'km-section-title', '日本語'));
      const jol = el('ol', 'km-senses');
      for (const d of entry.definitionsJa) jol.appendChild(el('li', 'km-sense', d));
      ja.appendChild(jol);
      article.appendChild(ja);
    }

    const error = el('div', 'km-error');
    error.setAttribute('role', 'alert');
    error.hidden = true;
    article.appendChild(error);

    handlers.existingCount(entry.headword).then(
      (n) => {
        if (gen !== this.generation || n <= 0) return;
        badge.textContent = `Already in deck (${n})`;
        badge.hidden = false;
      },
      () => { /* badge is informational only */ },
    );

    add.addEventListener('click', async () => {
      add.disabled = true;
      add.className = 'km-add km-add-adding';
      add.textContent = 'Adding…';
      error.hidden = true;
      error.replaceChildren();
      try {
        await handlers.onAdd(entry, result.matchedText, result);
        add.className = 'km-add km-add-done';
        add.textContent = handlers.addedLabel ?? '✓ Added';
      } catch (e) {
        add.disabled = false;
        add.className = 'km-add km-add-error';
        add.textContent = 'Retry';
        error.appendChild(el('p', 'km-error-message', e instanceof Error ? e.message : String(e)));
        if (e instanceof UserFacingError && e.fix) error.appendChild(el('p', 'km-error-fix', e.fix));
        if (e instanceof UserFacingError && e.action === 'open-settings') {
          const open = el('button', 'km-open-settings', 'Open Settings');
          open.type = 'button';
          open.addEventListener('click', () => {
            send('settings.open', {}).catch((err) => console.warn('[mannengo] open settings', err));
          });
          error.appendChild(open);
        }
        error.hidden = false;
      }
    });

    return article;
  }
}
