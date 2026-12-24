import type { AnkiMedia } from '../anki/client';
import type { EnrichRequest, EnrichResult } from '../ai/connector';
import type { Settings } from '../shared/settings';
import { UserFacingError, type AiConfig, type Cue, type MineRequest, type MineResult } from '../shared/types';

export interface MineDeps {
  settings(): Promise<Settings>;
  ensureModel(url: string): Promise<void>;
  addMinedNote(url: string, deck: string, fields: Record<string, string>, media: { picture?: AnkiMedia[]; audio?: AnkiMedia[] }, site?: string): Promise<number>;
  updateFields(url: string, noteId: number, fields: Partial<Record<string, string>>, media?: { picture?: AnkiMedia[]; audio?: AnkiMedia[] }): Promise<void>;
  buildFields(req: MineRequest): Record<string, string>;
  buildMedia(req: MineRequest): { picture?: AnkiMedia[]; audio?: AnkiMedia[] };
  enrich(cfg: AiConfig, req: EnrichRequest): Promise<EnrichResult | null>;
  searchImages(apiKey: string, query: string): Promise<string[]>;
  /** Called once per card, when nothing more will be added to it. */
  finished?(): Promise<void>;
}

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

export async function mine(req: MineRequest, deps: MineDeps): Promise<MineResult> {
  const s = await deps.settings();
  if (!s.deck) throw new UserFacingError('Choose a deck in Settings', 'Pick the Anki deck new cards go to.', 'open-settings');
  await deps.ensureModel(s.ankiUrl);
  const noteId = await deps.addMinedNote(s.ankiUrl, s.deck, deps.buildFields(req), deps.buildMedia(req), req.media.site);
  // Otherwise the content script sends exactly one 'mine.context' later (it owns the timing).
  if (req.contextComplete && !req.audioPending) void enrichNote(noteId, req, deps);
  return { noteId };
}

/**
 * Late completion from the content script: final context and, on YouTube, the audio that was
 * still in the future at Add time. Stateless: everything needed arrives in `final`.
 */
export async function lateContext(noteId: number, context: Cue[], final: MineRequest | undefined, deps: MineDeps): Promise<void> {
  if (!final) { console.warn('[mannengo] mine.context without a request; ignored', noteId); return; }
  const req: MineRequest = { ...final, context, contextComplete: true, audioPending: false };
  try {
    const s = await deps.settings();
    const fields: Record<string, string> = { SentenceContext: deps.buildFields(req).SentenceContext };
    const audio = req.audio ? deps.buildMedia(req).audio : undefined;
    if (audio?.length) fields.Audio = ''; // replace, never append a second clip
    await deps.updateFields(s.ankiUrl, noteId, fields, audio?.length ? { audio } : undefined);
  } catch (e) {
    console.warn('[mannengo] late context update failed', e);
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
        // All entries of the clicked result, chosen one first: senseIndex indexes this flattened list.
        word: entry.headword, reading: entry.reading, entries: [entry, ...(req.alternatives ?? []).filter((e) => e.id !== entry.id)],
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
        await deps.updateFields(s.ankiUrl, noteId, { Image: '' }, { // replace, don't append
          picture: [{ filename: `km_${req.timestamp}_img.jpg`, fields: ['Image'], url: urls[0] }],
        });
      }
    }
  } catch (e) {
    console.warn('[mannengo] enrichment / image search failed', e);
  }
  await deps.finished?.().catch((e) => console.warn('[mannengo] sending the card failed', e));
}
