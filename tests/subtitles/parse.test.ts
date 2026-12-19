import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseSubtitles } from '../../src/subtitles/parse';
const f = (n: string) => readFileSync(`tests/fixtures/subs/${n}`, 'utf8');
describe('parseSubtitles', () => {
  it('parses SRT (BOM, html tags, multiline)', () => {
    const c = parseSubtitles(f('ep.srt'), 'ep.srt');
    expect(c[0]).toEqual({ start: 1, end: 2, text: 'おはよう' });
    expect(c[1]).toEqual({ start: 62.5, end: 64, text: 'こんにちは\n世界' });
  });
  it('parses ASS, strips tags, drops Sign style', () => {
    const c = parseSubtitles(f('ep.ass'), 'ep.ass');
    expect(c).toEqual([{ start: 5, end: 7.5, text: 'こんにちは\n世界' }]);
  });
  it('keeps sign styles when no other dialogue exists', () => {
    const t = 'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\nDialogue: 0,0:00:01.00,0:00:02.00,Sign,,0,0,0,,看板';
    expect(parseSubtitles(t, 'a.ass')).toHaveLength(1);
  });
  it('filters ASS styles by whole token', () => {
    const hdr = 'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n';
    const line = (s: string) => `Dialogue: 0,0:00:01.00,0:00:02.00,${s},,0,0,0,,x\n`;
    const run = (s: string) => parseSubtitles(hdr + line('Default') + line(s), 'a.ass').length;
    for (const s of ['Top', 'Edited', 'Default-Alt', 'Chopper', 'Speed', 'Opening Title']) expect(run(s), s).toBe(2);
    for (const s of ['Song_JP', 'OP', 'OP1', 'ED-romaji', 'Kara', 'Sign']) expect(run(s), s).toBe(1);
  });
  it('parses VTT with settings suffix', () => {
    const c = parseSubtitles(f('ep.vtt'), 'ep.vtt');
    expect(c).toEqual([{ start: 1, end: 3.5, text: 'やあ' }, { start: 3600, end: 3601, text: 'また' }]);
  });
  it('sniffs format when extension unknown, sorts output', () => {
    const t = '2\n00:00:05,000 --> 00:00:06,000\nB\n\n1\n00:00:01,000 --> 00:00:02,000\nA\n';
    expect(parseSubtitles(t, 'x.txt').map((c) => c.text)).toEqual(['A', 'B']);
    expect(parseSubtitles(f('ep.vtt'), 'x.txt')).toHaveLength(2);
    expect(parseSubtitles(f('ep.ass'), 'x')).toHaveLength(1);
  });
});
