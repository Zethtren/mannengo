import { iphoneApp } from '../shared/iphoneApp';
import { UserFacingError } from '../shared/types';
import { MODEL_DEF, MODEL_NAME } from './model';

export { FIELD_NAMES } from './model';
export type AnkiMedia = { filename: string; fields: string[]; data?: string; url?: string };

export const CORS_FIX =
  'Open Anki → Tools → Add-ons → AnkiConnect → Config, add `"*"` (or this extension\'s origin) to `webCorsOriginList`, restart Anki. Install AnkiConnect with code 2055492159 if missing.';

export async function anki<T>(url: string, action: string, params?: object): Promise<T> {
  const app = iphoneApp();
  if (app) { // it answers AnkiConnect's messages itself, for AnkiMobile
    const reply = (await app.sendNativeMessage('com.zeth.mannengo', { action, version: 6, params })) as { result: T; error: string | null };
    if (reply.error) throw new UserFacingError(reply.error);
    return reply.result;
  }
  let res: Response;
  try {
    res = await fetch(url, {
      method: 'POST',
      body: JSON.stringify({ action, version: 6, params }),
    });
  } catch {
    throw new UserFacingError("Can't reach AnkiConnect.", CORS_FIX);
  }
  let body: { result: T; error: string | null };
  try {
    body = await res.json();
  } catch {
    throw new UserFacingError('Unexpected response from AnkiConnect.', CORS_FIX);
  }
  if (body.error) throw new UserFacingError(body.error);
  return body.result;
}

export async function ensureModel(url: string): Promise<void> {
  const names = await anki<string[]>(url, 'modelNames');
  if (names.includes(MODEL_NAME)) return;
  await anki(url, 'createModel', MODEL_DEF);
}

export const deckNames = (url: string) => anki<string[]>(url, 'deckNames');

const esc = (s: string) => s.replace(/[\\"*_]/g, (c) => '\\' + c);

export async function countExisting(url: string, deck: string, word: string): Promise<number> {
  const ids = await anki<number[]>(url, 'findNotes', {
    query: `deck:"${esc(deck)}" "note:${MODEL_NAME}" "Word:${esc(word)}"`,
  });
  return ids.length;
}

export async function addMinedNote(
  url: string,
  deck: string,
  fields: Record<string, string>,
  media: { picture?: AnkiMedia[]; audio?: AnkiMedia[] },
  site = 'unknown',
): Promise<number> {
  return anki<number>(url, 'addNote', {
    note: {
      deckName: deck,
      modelName: MODEL_NAME,
      fields,
      options: { allowDuplicate: true, duplicateScope: 'deck' },
      tags: ['mannengo', site],
      ...(media.picture?.length ? { picture: media.picture } : {}),
      ...(media.audio?.length ? { audio: media.audio } : {}),
    },
  });
}

export async function updateFields(
  url: string,
  noteId: number,
  fields: Partial<Record<string, string>>,
  media?: { picture?: AnkiMedia[]; audio?: AnkiMedia[] },
): Promise<void> {
  // AnkiConnect sets `fields` first, then appends media tags: pass the field as '' to replace.
  await anki(url, 'updateNoteFields', {
    note: {
      id: noteId, fields,
      ...(media?.picture?.length ? { picture: media.picture } : {}),
      ...(media?.audio?.length ? { audio: media.audio } : {}),
    },
  });
}
