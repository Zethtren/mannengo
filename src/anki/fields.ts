import type { MineRequest } from '../shared/types';
import type { AnkiMedia } from './client';
import { FIELD_NAMES } from './model';

const esc = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const nl = (s: string) => s.replace(/\r?\n/g, '<br>');

const SMALL_KANA = new Set([...'ゃゅょぁぃぅぇぉゎャュョァィゥェォヮ']);

export function moraCount(reading: string): number {
  let n = 0;
  for (const ch of reading) if (!SMALL_KANA.has(ch)) n++;
  return n;
}

export type PitchClass = 'heiban' | 'atamadaka' | 'nakadaka' | 'odaka';

export function pitchClass(pos: number, mora: number): PitchClass {
  if (pos === 0) return 'heiban';
  if (pos === 1) return 'atamadaka';
  if (pos === mora) return 'odaka';
  return 'nakadaka';
}

function pitchHtml(reading: string, pitch: number[]): string {
  if (!pitch.length) return '';
  const mora = moraCount(reading);
  return pitch
    .map((p) => `<span class="pitch ${pitchClass(p, mora)}">${esc(reading)} [${p}]</span>`)
    .join('・');
}

function boldFirst(text: string, matched: string): string {
  const i = matched ? text.indexOf(matched) : -1;
  if (i < 0) return nl(esc(text));
  return nl(esc(text.slice(0, i)) + '<b>' + esc(matched) + '</b>' + esc(text.slice(i + matched.length)));
}

function list(items: string[]): string {
  return `<ol>${items.map((i) => `<li>${i}</li>`).join('')}</ol>`;
}

export function formatTime(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

function sourceHtml(req: MineRequest): string {
  const { media, cue } = req;
  const parts: string[] = [media.site];
  if (media.showTitle) parts.push(media.showTitle);
  if (media.seasonNumber != null && media.episodeNumber != null)
    parts.push(`S${media.seasonNumber}E${media.episodeNumber}`);
  else if (media.episodeNumber != null) parts.push(`E${media.episodeNumber}`);
  parts.push(formatTime(cue.start));
  let href = media.url;
  if (media.site === 'youtube') {
    href += (href.includes('?') ? '&' : '?') + `t=${Math.floor(cue.start)}s`;
  }
  return `<a href="${esc(href)}">${esc(parts.join(' · '))}</a>`;
}

export function buildFields(req: MineRequest): Record<string, string> {
  const { entry, matchedText, cue, context } = req;
  const others = context.filter((c) => !(c.start === cue.start && c.text === cue.text));
  const before = others.filter((c) => c.start < cue.start);
  const after = others.filter((c) => c.start >= cue.start);
  const ctx = [
    ...before.map((c) => nl(esc(c.text))),
    boldFirst(cue.text, matchedText).replace(/^(.*)$/s, '<b>$1</b>'),
    ...after.map((c) => nl(esc(c.text))),
  ];
  const out: Record<string, string> = Object.fromEntries(FIELD_NAMES.map((f) => [f, '']));
  out.Word = esc(entry.headword);
  out.Reading = esc(entry.reading);
  out.PitchAccent = pitchHtml(entry.reading, entry.pitch);
  out.DefinitionEN = list(
    entry.senses.map((s) => {
      const pos = s.pos.length ? `<i>${esc(s.pos.join(', '))}</i> ` : '';
      return pos + esc(s.glosses.join('; '));
    }),
  );
  out.DefinitionJA = entry.definitionsJa.length ? list(entry.definitionsJa.map(esc)) : '';
  out.Sentence = boldFirst(cue.text, matchedText);
  out.SentenceContext = ctx.join('<br>');
  out.Source = sourceHtml(req);
  return out;
}

function hash(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}

export function buildMedia(req: MineRequest): { picture?: AnkiMedia[]; audio?: AnkiMedia[] } {
  const out: { picture?: AnkiMedia[]; audio?: AnkiMedia[] } = {};
  const name = (seed: string, ext: string) => `km_${req.timestamp}_${hash(seed)}.${ext}`;
  if (req.screenshot) {
    out.picture = [{ filename: name(req.screenshot.base64, 'jpg'), fields: ['Image'], data: req.screenshot.base64 }];
  } else if (req.media.thumbnailUrl) {
    out.picture = [{ filename: name(req.media.thumbnailUrl, 'jpg'), fields: ['Image'], url: req.media.thumbnailUrl }];
  }
  if (req.audio) {
    out.audio = [{ filename: name(req.audio.base64, 'wav'), fields: ['Audio'], data: req.audio.base64 }];
  }
  return out;
}
