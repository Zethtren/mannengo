import { describe, it, expect } from 'vitest';
import { buildFields, buildMedia } from '../../src/anki/fields';
import type { MineRequest, DictEntry } from '../../src/shared/types';

const entry = (pitch: number[], reading = 'たべる'): DictEntry => ({
  id: 1, headword: '食べる', reading, senses: [{ pos: ['v1'], glosses: ['to eat', 'to live on'], misc: [] }],
  definitionsJa: [], pitch, common: true,
});
const req = (over: Partial<MineRequest> = {}): MineRequest => ({
  entry: entry([0]), matchedText: '食べた',
  cue: { start: 65, end: 67, text: 'もう食べた？' },
  context: [], contextComplete: true,
  media: { site: 'youtube', url: 'https://youtube.com/watch?v=abc', showTitle: 'Show' },
  timestamp: 1000, ...over,
});

describe('buildFields', () => {
  it('bolds matched text', () => {
    expect(buildFields(req()).Sentence).toBe('もう<b>食べた</b>？');
  });
  it('converts newlines', () => {
    expect(buildFields(req({ cue: { start: 0, end: 1, text: 'あ\n食べた' } })).Sentence).toBe('あ<br><b>食べた</b>');
  });
  it('builds context of 4 parts', () => {
    const r = req({
      context: [
        { start: 60, end: 61, text: 'a' }, { start: 62, end: 64, text: 'b' },
        { start: 68, end: 69, text: 'c' },
      ],
    });
    const parts = buildFields(r).SentenceContext.split('<br>');
    expect(parts).toHaveLength(4);
    expect(parts[2]).toBe('<b>もう<b>食べた</b>？</b>');
  });
  it('classifies pitch', () => {
    const cls = (p: number[], reading: string) => buildFields(req({ entry: entry(p, reading) })).PitchAccent;
    expect(cls([0], 'たべたい')).toContain('heiban');
    expect(cls([1], 'たべたい')).toContain('atamadaka');
    expect(cls([4], 'たべたい')).toContain('odaka');
    expect(cls([2], 'たべたい')).toContain('nakadaka');
    expect(cls([2], 'きょう')).toContain('odaka'); // 2 mora
    expect(cls([], 'たべたい')).toBe('');
  });
  it('builds definitions and source', () => {
    const f = buildFields(req());
    expect(f.DefinitionEN).toBe('<ol><li><i>v1</i> to eat; to live on</li></ol>');
    expect(f.DefinitionJA).toBe('');
    expect(f.AIDefinition).toBe('');
    expect(f.Source).toContain('youtube · Show · 01:05');
    expect(f.Source).toContain('&amp;t=65s');
  });
  it('formats season/episode', () => {
    const f = buildFields(req({ media: { site: 'netflix', url: 'https://n/1', showTitle: 'S', seasonNumber: 2, episodeNumber: 3 } }));
    expect(f.Source).toContain('netflix · S · S2E3 · 01:05');
    expect(f.Source).not.toContain('t=65s');
  });
});

describe('buildMedia', () => {
  it('uses thumbnail for DRM sites', () => {
    const m = buildMedia(req({ media: { site: 'netflix', url: 'u', showTitle: 's', thumbnailUrl: 'https://t/x.jpg' } }));
    expect(m.picture![0].url).toBe('https://t/x.jpg');
    expect(m.audio).toBeUndefined();
  });
  it('uses screenshot and audio data', () => {
    const m = buildMedia(req({ screenshot: { base64: 'AAA', mime: 'image/jpeg' }, audio: { base64: 'BBB', mime: 'audio/wav' } }));
    expect(m.picture![0].data).toBe('AAA');
    expect(m.picture![0].filename).toMatch(/^km_1000_[0-9a-f]{8}\.jpg$/);
    expect(m.audio![0].filename).toMatch(/\.wav$/);
  });
});
