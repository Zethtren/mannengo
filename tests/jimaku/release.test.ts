import { describe, it, expect } from 'vitest';
import { releaseSignature, releaseScore, pickFileIndex } from '../../src/jimaku/release';
import type { JimakuFile } from '../../src/shared/types';

const f = (name: string, episode: number | null, i = 0): JimakuFile => ({ entryId: 1, name, url: `u${i}:${name}`, size: 1, episode });

describe('releaseSignature', () => {
  it.each([
    ['[SubsPlease] Foo - 03 (1080p).srt', '[SubsPlease] Foo - ## (1080p).srt'],
    ['[SubsPlease] Foo - 03v2 (1080p).srt', '[SubsPlease] Foo - ## (1080p).srt'],
    ['Foo.S01E03.WEB.ja.srt', 'Foo.S01E##.WEB.ja.srt'],
    ['[Sub] 葬送のフリーレン 第3話.ass', '[Sub] 葬送のフリーレン 第##話.ass'],
    ['Foo EP03.srt', 'Foo EP##.srt'],
    ['Foo_03.srt', 'Foo_##.srt'],
    ['Foo [03].srt', 'Foo [##].srt'],
    ['[Erai-raws] Foo - 03 [1080p][ABCD1234].ass', '[Erai-raws] Foo - ## [1080p][#crc].ass'],
  ])('%s', (name, sig) => expect(releaseSignature(name)).toBe(sig));
  it('keeps names without an episode number as-is (batch zips)', () =>
    expect(releaseSignature('Foo Season 1.zip')).toBe('Foo Season 1.zip'));
  it('is the same for every episode of a release', () =>
    expect(releaseSignature('[SubsPlease] Foo - 11 (1080p).srt')).toBe(releaseSignature('[SubsPlease] Foo - 03 (1080p).srt')));
});

describe('releaseScore', () => {
  const sig = releaseSignature('Foo - S01E03 - The Start.srt');
  it('exact signature scores highest', () => expect(releaseScore(releaseSignature('[A] Foo - 03.srt'), '[A] Foo - 07.srt')).toBe(2));
  it('same prefix and extension (varying episode titles) scores 1', () => expect(releaseScore(sig, 'Foo - S01E04 - Another Title.srt')).toBe(1));
  it('different extension or group scores 0', () => {
    expect(releaseScore(sig, 'Foo - S01E04 - Another Title.ass')).toBe(0);
    expect(releaseScore(releaseSignature('[A] Foo - 03.srt'), '[B] Foo - 07.srt')).toBe(0);
  });
  it('is case-insensitive', () => expect(releaseScore(releaseSignature('[a] foo - 03.SRT'), '[A] Foo - 07.srt')).toBe(2));
});

describe('pickFileIndex', () => {
  const files = [
    f('[A] Foo - 04.srt', 4, 0), f('[B] Foo - 04 (1080p).ass', 4, 1), f('[B] Foo - 03 (1080p).ass', 3, 2), f('Foo batch.zip', null, 3),
  ];
  it('picks this episode’s file from the remembered release', () =>
    expect(pickFileIndex(files, 4, releaseSignature('[B] Foo - 01 (1080p).ass'))).toBe(1));
  it('never picks another episode’s file', () =>
    expect(pickFileIndex([f('[A] Foo - 04.srt', 4), f('[B] Foo - 03.ass', 3)], 4, releaseSignature('[B] Foo - 01.ass'))).toBe(0));
  it('can pick a remembered batch zip', () => expect(pickFileIndex(files, 4, 'Foo batch.zip')).toBe(3));
  it('falls back to the default order (0) without memory or a match', () => {
    expect(pickFileIndex(files, 4, undefined)).toBe(0);
    expect(pickFileIndex(files, 4, releaseSignature('[C] Foo - 01.srt'))).toBe(0);
    expect(pickFileIndex([], 4, 'x')).toBe(0);
  });
});
