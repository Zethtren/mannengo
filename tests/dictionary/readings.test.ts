import { describe, it, expect } from 'vitest';
import { segment, surfaceRuby } from '../../src/dictionary/segment';
import type { DictEntry, LookupResult } from '../../src/shared/types';

const show = (surface: string, term: string, reading: string) =>
  surfaceRuby(surface, term, reading, 0).map((r) => `${surface.slice(r.start, r.end)}=${r.reading}`).join('|');

describe('readings of words as they appear', () => {
  it.each([
    ['撫子', '撫子', 'なでしこ', '撫子=なでしこ'],
    ['食べた', '食べる', 'たべる', '食=た'],
    ['行って', '行く', 'いく', '行=い'],
    ['食べ物', '食べ物', 'たべもの', '食=た|物=もの'],
    ['取り出した', '取り出す', 'とりだす', '取=と|出=だ'],
    ['ひらがな', 'ひらがな', 'ひらがな', ''],
    ['来る', '来る', 'くる', '来=く'], ['来れば', '来る', 'くる', '来=く'],
    ['来た', '来る', 'くる', '来=き'], ['来ます', '来る', 'くる', '来=き'], ['来なさい', '来る', 'くる', '来=き'],
    ['来ない', '来る', 'くる', '来=こ'], ['来られる', '来る', 'くる', '来=こ'], ['来い', '来る', 'くる', '来=こ'],
    ['小さ過ぎる', '小さい', 'ちいさい', '小=ちい|過=す'],
    ['出来た', '出来る', 'できる', '出来=でき'],
  ])('%s (%s, %s) → %s', (surface, term, reading, out) => { expect(show(surface, term, reading)).toBe(out); });

  it('segment returns them with offsets into the whole text, using the likeliest entry', async () => {
    const entry = (id: number, reading: string, freq: number): DictEntry => ({ id, headword: '市場', reading, senses: [], definitionsJa: [], pitch: [], common: true, freq });
    const lookup = async (t: string): Promise<LookupResult[]> => t.startsWith('市場')
      ? [{ matchedText: '市場', dictionaryForm: '市場', reasons: [], entries: [entry(1, 'いちば', 9000), entry(2, 'しじょう', 2000)] }] : [];
    const segs = await segment('あ\n市場', lookup);
    expect(segs.find((s) => s.word)).toEqual({ start: 2, end: 4, word: true, ruby: [{ start: 2, end: 4, reading: 'しじょう' }] });
    expect(segs.filter((s) => !s.word).every((s) => !('ruby' in s))).toBe(true);
  });

  it('a word normally written in kana does not lend its reading to the kanji', async () => {
    const e = (id: number, headword: string, reading: string, freq: number, uk = false): DictEntry =>
      ({ id, headword, reading, senses: [{ pos: [], glosses: [], misc: uk ? ['word usually written using kana alone'] : [] }], definitionsJa: [], pitch: [], common: true, freq });
    const hit = (matchedText: string, dictionaryForm: string, entry: DictEntry): LookupResult => ({ matchedText, dictionaryForm, reasons: [], entries: [entry] });
    const read = async (text: string, hits: LookupResult[]) => (await segment(text, async (t) => (t === text ? hits : [])))[0].ruby![0].reading;
    expect(await read('彼', [hit('彼', '彼', e(1, '彼', 'あれ', 10, true)), hit('彼', '彼', e(2, '彼', 'かれ', 50))])).toBe('かれ');
    expect(await read('事', [hit('事', '事', e(5, '事', 'じ', 80401)), hit('事', '事', e(6, '事', 'こと', 15, true))])).toBe('こと');
    expect(await read('行った', [hit('行った', '行る', e(3, '遣る', 'やる', 10)), hit('行った', '行く', e(4, '行く', 'いく', 20))])).toBe('い');
  });
});
