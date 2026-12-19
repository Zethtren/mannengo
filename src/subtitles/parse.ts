import type { Cue } from '../shared/types';

const SKIP_TOKEN = /^(signs?|songs?|op|ed|kara|karaoke)\d*$/i;

/** Match whole tokens of the style name (split on non-alphanumerics and camelCase boundaries). */
const SKIP_STYLE = {
  test(style: string): boolean {
    return style
      .replace(/([a-z])([A-Z])/g, '$1 $2')
      .split(/[^A-Za-z0-9]+/)
      .some((t) => SKIP_TOKEN.test(t));
  },
};

function ts(s: string): number {
  const m = s.trim().match(/^(?:(\d+):)?(\d+):(\d+)(?:[.,](\d+))?$/);
  if (!m) return NaN;
  const frac = m[4] ? Number('0.' + m[4]) : 0;
  return Number(m[1] ?? 0) * 3600 + Number(m[2]) * 60 + Number(m[3]) + frac;
}

const clean = (t: string) =>
  t.replace(/<[^>]*>/g, '').replace(/\r/g, '').trim();

function parseTimed(text: string): Cue[] {
  const cues: Cue[] = [];
  const blocks = text.split(/\n{2,}/);
  for (const block of blocks) {
    const lines = block.split('\n');
    const i = lines.findIndex((l) => l.includes('-->'));
    if (i < 0) continue;
    const [a, rest] = lines[i].split('-->');
    const start = ts(a);
    const end = ts(rest.trim().split(/\s+/)[0]);
    const body = clean(lines.slice(i + 1).join('\n'));
    if (Number.isNaN(start) || Number.isNaN(end) || !body) continue;
    cues.push({ start, end, text: body });
  }
  return cues;
}

function parseAss(text: string): Cue[] {
  let cols = ['layer', 'start', 'end', 'style', 'name', 'marginl', 'marginr', 'marginv', 'effect', 'text'];
  const rows: { cue: Cue; style: string }[] = [];
  for (const raw of text.split('\n')) {
    const line = raw.replace(/\r$/, '').trim();
    if (/^Format:/i.test(line) && /\bText\b/i.test(line) && /\bStart\b/i.test(line)) {
      cols = line.slice(7).split(',').map((c) => c.trim().toLowerCase());
      continue;
    }
    if (!/^Dialogue:/i.test(line)) continue;
    const parts = line.slice(9).split(',');
    const ti = cols.indexOf('text');
    const get = (k: string) => parts[cols.indexOf(k)] ?? '';
    const body = parts.slice(ti).join(',');
    const start = ts(get('start'));
    const end = ts(get('end'));
    const t = body
      .replace(/\{[^}]*\}/g, '')
      .replace(/\\[Nn]/g, '\n')
      .replace(/\\h/g, ' ');
    const textOut = clean(t);
    if (Number.isNaN(start) || Number.isNaN(end) || !textOut) continue;
    rows.push({ cue: { start, end, text: textOut }, style: get('style').trim() });
  }
  const dialogue = rows.filter((r) => !SKIP_STYLE.test(r.style));
  return (dialogue.length ? dialogue : rows).map((r) => r.cue);
}

type Fmt = 'srt' | 'ass' | 'vtt';

function detect(text: string, filename: string): Fmt {
  const ext = filename.toLowerCase().match(/\.(srt|ass|ssa|vtt)$/)?.[1];
  if (ext === 'srt') return 'srt';
  if (ext === 'ass' || ext === 'ssa') return 'ass';
  if (ext === 'vtt') return 'vtt';
  if (/^WEBVTT/.test(text)) return 'vtt';
  if (/^\[Script Info\]/im.test(text) || /^Dialogue:/m.test(text)) return 'ass';
  return 'srt';
}

export function parseSubtitles(text: string, filename: string): Cue[] {
  const norm = text.replace(/^﻿/, '').replace(/\r\n?/g, '\n');
  const cues = detect(norm, filename) === 'ass' ? parseAss(norm) : parseTimed(norm);
  return cues.sort((a, b) => a.start - b.start);
}
