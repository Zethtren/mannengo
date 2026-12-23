import type { AiConfig, Cue, JimakuEntry, JimakuFile, LookupResult, MediaInfo, MineRequest, MineResult, Segment, UserFacingAction } from './types';

export interface MessageMap {
  'lookup':            { req: { text: string };                    res: LookupResult[] };
  'anki.status':       { req: {};                                  res: { ok: boolean; version?: number; error?: string; fix?: string } };
  'anki.decks':        { req: {};                                  res: string[] };
  'anki.countExisting':{ req: { word: string };                    res: number };
  'mine':              { req: MineRequest;                         res: MineResult };
  // Late completion (DOM-site context and/or YouTube audio). `req` is the final MineRequest
  // (context, audio, contextAudio filled in); the background is stateless between the two calls.
  'mine.context':      { req: { noteId: number; context: Cue[]; req?: MineRequest }; res: void };
  // entryId: a remembered Jimaku entry; skips the title search (falls back to it if the entry is gone).
  'jimaku.search':     { req: { media: MediaInfo; query?: string; entryId?: number }; res: JimakuFile[] };
  'jimaku.entries':   { req: { query: string };                   res: JimakuEntry[] }; // for choosing a show and season by hand
  'jimaku.fetch':      { req: { file: JimakuFile; episode?: number | null }; res: Cue[] };
  'ai.test':           { req: { config: AiConfig };                res: { ok: boolean; supportsAudio: boolean; error?: string } };
  'settings.open':     { req: {};                                  res: void };
  'tab.id':            { req: {};                                  res: number };   // sender's tab (content scripts can't see it)
  'segment':           { req: { text: string };                    res: Segment[] }; // split a subtitle line into words
}
export type MessageType = keyof MessageMap;
export type Envelope<T extends MessageType = MessageType> = { type: T; payload: MessageMap[T]['req'] };
export type Reply<T extends MessageType> = { ok: true; value: MessageMap[T]['res'] } | { ok: false; error: string; fix?: string; action?: UserFacingAction };
