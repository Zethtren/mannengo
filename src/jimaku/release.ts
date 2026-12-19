import type { JimakuFile } from '../shared/types';
import { episodeSpan } from './match';

/**
 * A "release" is one group's naming pattern across a season: the filename with the episode
 * number (and any v2 revision) replaced by "##" and per-file CRC tags by "[#crc]".
 * "[SubsPlease] Foo - 03 (1080p).srt" → "[SubsPlease] Foo - ## (1080p).srt".
 * Names without an episode number (batch zips) are their own signature.
 */
export function releaseSignature(name: string): string {
  const span = episodeSpan(name);
  const sig = span ? name.slice(0, span.start) + '##' + name.slice(span.end) : name;
  return sig.replace(/\[[0-9A-Fa-f]{8}\]/g, '[#crc]');
}

const norm = (s: string) => s.toLowerCase().replace(/\s+/g, ' ').trim();
const extOf = (s: string) => s.toLowerCase().split('.').pop() ?? '';

/** 2 = same release; 1 = same text before the episode number and same extension (episode titles vary); 0 = different. */
export function releaseScore(signature: string, name: string): number {
  const a = norm(signature);
  const b = norm(releaseSignature(name));
  if (a === b) return 2;
  const i = a.indexOf('##');
  const j = b.indexOf('##');
  if (i < 0 || j < 0 || extOf(a) !== extOf(b)) return 0;
  return a.slice(0, i) === b.slice(0, j) ? 1 : 0;
}

/**
 * Index of this episode's file from the remembered release, or 0 (the default ranking's pick)
 * when nothing matches. Files numbered for another episode are never picked.
 */
export function pickFileIndex(files: JimakuFile[], episode: number | null | undefined, release: string | undefined): number {
  if (!release) return 0;
  let best = 0;
  let bestScore = 0;
  files.forEach((f, i) => {
    if (episode != null && f.episode !== null && f.episode !== episode) return;
    const s = releaseScore(release, f.name);
    if (s > bestScore) { best = i; bestScore = s; }
  });
  return best;
}
