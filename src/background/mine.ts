import type { AnkiMedia } from '../anki/client';
import type { EnrichRequest, EnrichResult } from '../ai/connector';
import type { Settings } from '../shared/settings';
import { UserFacingError, type AiConfig, type Cue, type MineRequest, type MineResult } from '../shared/types';

export interface MineDeps {
  settings(): Promise<Settings>;
  ensureModel(url: string): Promise<void>;
  addMinedNote(url: string, deck: string, fields: Record<string, string>, media: { picture?: AnkiMedia[]; audio?: AnkiMedia[] }, site?: string): Promise<number>;
  updateFields(url: string, noteId: number, fields: Partial<Record<string, string>>, media?: { picture?: AnkiMedia[] }): Promise<void>;
  buildFields(req: MineRequest): Record<string, string>;
  buildMedia(req: MineRequest): { picture?: AnkiMedia[]; audio?: AnkiMedia[] };
  enrich(cfg: AiConfig, req: EnrichRequest): Promise<EnrichResult | null>;
  searchImages(apiKey: string, query: string): Promise<string[]>;
}

export const CONTEXT_FALLBACK_MS = 60_000;

const esc = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const nl = (s: string) => esc(s).replace(/\r?\n/g, '<br>');

/** Memoise an async init for the lifetime of the service worker; reset on failure. */
export function cachedOnce(fn: (url: string) => Promise<void>): (url: string) => Promise<void> {
  let p: Promise<void> | null = null;
  return (url) => {
    p ??= fn(url).catch((e) => { p = null; throw e; });
    return p;
  };
}

const pending = new Map<number, { req: MineRequest; timer: ReturnType<typeof setTimeout> }>();

export async function mine(req: MineRequest, deps: MineDeps): Promise<MineResult> {
  const s = await deps.settings();
  if (!s.deck) throw new UserFacingError('Choose a deck first', 'Open Settings → Anki');
  await deps.ensureModel(s.ankiUrl);
  const noteId = await deps.addMinedNote(s.ankiUrl, s.deck, deps.buildFields(req), deps.buildMedia(req), req.media.site);
  if (req.contextComplete) {
    void enrichNote(noteId, req, deps);
  } else {
    const timer = setTimeout(() => {
      const p = pending.get(noteId);
      if (!p) return;
      pending.delete(noteId);
      void enrichNote(noteId, p.req, deps);
    }, CONTEXT_FALLBACK_MS);
    pending.set(noteId, { req, timer });
  }
  return { noteId };
}

export async function lateContext(noteId: number, context: Cue[], deps: MineDeps): Promise<void> {
  const p = pending.get(noteId);
  if (!p) return;
  clearTimeout(p.timer);
  pending.delete(noteId);
  const req: MineRequest = { ...p.req, context, contextComplete: true };
  try {
    const s = await deps.settings();
    await deps.updateFields(s.ankiUrl, noteId, { SentenceContext: deps.buildFields(req).SentenceContext });
  } catch (e) {
    console.warn('kotoba-mine: context update failed', e);
  }
  await enrichNote(noteId, req, deps);
}

export async function enrichNote(noteId: number, req: MineRequest, deps: MineDeps): Promise<void> {
  try {
    const s = await deps.settings();
    const { entry } = req;
    let q: string | undefined;
    if (s.ai) {
      const before = req.context.filter((c) => c.start < req.cue.start);
      const after = req.context.filter((c) => c.start > req.cue.start);
      const needJa = entry.definitionsJa.length === 0;
      const r = await deps.enrich(s.ai, {
        word: entry.headword, reading: entry.reading, entries: [entry],
        sentence: req.cue.text, before, after, media: req.media,
        audio: req.contextAudio ?? req.audio, needJaDefinition: needJa,
      });
      if (r) {
        const fields: Record<string, string> = {};
        if (r.gloss) {
          const n = r.senseIndex !== null ? `${r.senseIndex + 1}. ` : '';
          fields.AIDefinition = nl(n + r.gloss);
        }
        const notes = [r.nuance && nl(r.nuance), r.correctedSentence && `Heard: ${nl(r.correctedSentence)}`].filter(Boolean);
        if (notes.length) fields.AINotes = notes.join('<br>');
        if (needJa && r.jaDefinition) fields.DefinitionJA = `<ol><li>${esc(r.jaDefinition)}</li></ol>`;
        if (Object.keys(fields).length) await deps.updateFields(s.ankiUrl, noteId, fields);
      }
      q = r?.imageQuery || undefined;
    }
    if (s.imageSearch.enabled && !req.screenshot && q && s.imageSearch.apiKey) {
      const urls = await deps.searchImages(s.imageSearch.apiKey, q);
      if (urls[0]) {
        await deps.updateFields(s.ankiUrl, noteId, {}, {
          picture: [{ filename: `km_${req.timestamp}_img.jpg`, fields: ['Image'], url: urls[0] }],
        });
      }
    }
  } catch (e) {
    console.warn('kotoba-mine: enrichment failed', e);
  }
}
