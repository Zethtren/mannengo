import { describe, it, expect } from 'vitest';
import { episodeFromFilename, titleScore } from '../../src/jimaku/match';
const media = { site: 'crunchyroll', url: '', showTitle: 'Frieren: Beyond Journey’s End Season 1' } as const;
describe('episodeFromFilename', () => {
  it.each([
    ['Frieren - 05 [1080p].srt', 5], ['[Sub] 葬送のフリーレン 第05話.ass', 5], ['Show.S01E05.WEB.vtt', 5],
    ['第5話.srt', 5], ['Show E05.srt', 5], ['Show [05].srt', 5], ['Show_05.srt', 5],
  ])('%s', (n, e) => expect(episodeFromFilename(n)).toBe(e));
  it('ignores resolution', () => expect(episodeFromFilename('Show 1080p.srt')).toBeNull());
});
describe('titleScore', () => {
  it('matches english name ignoring season/punctuation', () =>
    expect(titleScore(media, { name: 'Sousou no Frieren', english_name: 'Frieren: Beyond Journey’s End' })).toBe(1));
  const jp = { site: 'crunchyroll', url: '', showTitle: '葬送のフリーレン' } as const;
  it('CJK: season suffix', () => expect(titleScore(jp, { name: 'x', japanese_name: '葬送のフリーレン 第2期' })).toBeGreaterThanOrEqual(0.5));
  it('CJK: movie prefix', () => expect(titleScore(jp, { name: 'x', japanese_name: '劇場版葬送のフリーレン' })).toBeGreaterThanOrEqual(0.5));
  it('CJK: unrelated', () => expect(titleScore(jp, { name: 'x', japanese_name: '鬼滅の刃' })).toBeLessThan(0.5));
  it('low for unrelated', () => expect(titleScore(media, { name: 'Naruto' })).toBeLessThan(0.5));
});
