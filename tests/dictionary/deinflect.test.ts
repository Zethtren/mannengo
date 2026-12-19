import { describe, it, expect } from 'vitest';
import { deinflect } from '../../src/dictionary/deinflect';

const terms = (s: string) => deinflect(s).map((c) => c.term);

describe('deinflect', () => {
  it('always includes the input itself with no reasons', () => {
    expect(deinflect('食べた')).toContainEqual(expect.objectContaining({ term: '食べた', reasons: [] }));
  });

  it.each([
    ['食べた', '食べる'],
    ['食べなかった', '食べる'],
    ['行って', '行く'],
    ['行かなかった', '行く'],
    ['見られる', '見る'],
    ['来ない', '来る'],
    ['した', 'する'],
    ['静かな', '静か'],
    ['高くて', '高い'],
    ['読ませられた', '読む'],
    // extra coverage beyond the brief
    ['食べている', '食べる'],
    ['ありません', 'ある'],
    ['食べさせられなかった', '食べる'],
    ['勉強しました', '勉強する'],
    ['いらっしゃいます', 'いらっしゃる'],
  ])('%s -> %s', (inflected, base) => {
    expect(terms(inflected)).toContain(base);
  });

  it('reports the transform chain as reasons, innermost first', () => {
    const c = deinflect('食べなかった').find((x) => x.term === '食べる');
    expect(c?.reasons).toEqual(['negative', '-た']);
  });

  it('does not produce dictionary forms from text that is not inflected', () => {
    expect(terms('猫')).toEqual(['猫']);
  });
});
