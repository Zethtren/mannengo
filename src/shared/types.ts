export type SiteId = 'youtube' | 'netflix' | 'disney' | 'max' | 'crunchyroll' | 'viki';
/** A reading to draw above text.slice(start, end). */
export interface Ruby { start: number; end: number; reading: string }
export interface Cue { start: number; end: number; text: string; ruby?: Ruby[] } // start/end in seconds
export interface MediaInfo {
  site: SiteId; url: string; showTitle: string;
  episodeTitle?: string; seasonNumber?: number; episodeNumber?: number;
  thumbnailUrl?: string;
  seriesId?: string;             // site's stable series id when known (Crunchyroll /series/<id>)
}
export interface Sense { pos: string[]; glosses: string[]; misc: string[] }
/** Another reading of the same word (魚: うお beside さかな). `freq`/`kanaFreq`/`pitch` belong to this reading only. */
export interface AltReading { reading: string; pitch: number[]; freq?: number; kanaFreq?: number }
export interface DictEntry {
  id: number; headword: string; reading: string;
  senses: Sense[];               // English (JMdict)
  definitionsJa: string[];       // Japanese Wiktionary, may be []
  pitch: number[];               // downstep positions (Kanjium), may be []
  common: boolean;
  freq?: number;                 // JPDB frequency rank (lower = more frequent); absent = unknown
  kanaFreq?: number;             // JPDB rank of the word written in kana (= freq for kana headwords)
  altReadings?: AltReading[];    // other readings of a kanji headword; absent if none
  mainKanaFreq?: number;         // set by lookup() on an entry shown with an alternate reading: the main reading's kana rank (for splitting only, never shown)
}
export interface LookupResult {
  matchedText: string;           // surface text consumed from the scan string
  dictionaryForm: string;        // deinflected form that hit
  reasons: string[];             // e.g. ['past', 'negative']
  respelled?: 'drawn-out' | 'other'; // found only by respelling the text: うおお〜 → うぉー, or すっっごーーい → すごい, てきすと → テキスト
  entries: DictEntry[];
}
export interface MediaBlob { base64: string; mime: 'audio/wav' | 'image/jpeg' }
export interface MineRequest {
  entry: DictEntry; matchedText: string;
  cue: Cue; context: Cue[]; contextComplete: boolean;   // false on DOM sites until following cues seen
  media: MediaInfo; timestamp: number;
  screenshot?: MediaBlob; audio?: MediaBlob; contextAudio?: MediaBlob;
  /** Every entry of the clicked LookupResult except `entry` (AI sees all of them, `entry` first). */
  alternatives?: DictEntry[];
  /** Content will send a 'mine.context' follow-up (with audio once buffered); don't enrich yet. */
  audioPending?: boolean;
}
export interface MineResult { noteId: number }
export type AiProviderId = 'gemini' | 'openai' | 'anthropic' | 'openai-compatible';
export interface AiConfig { provider: AiProviderId; baseUrl: string; apiKey: string; model: string; audioOverride?: boolean }
export interface JimakuFile { entryId: number; name: string; url: string; size: number; episode: number | null }
/** A Jimaku entry (one season of a show). `show` is the same for every season of it. */
export interface JimakuEntry { id: number; name: string; show: string; season: number }
export type UserFacingAction = 'open-settings';
export class UserFacingError extends Error {
  constructor(message: string, public fix?: string, public action?: UserFacingAction) { super(message); this.name = 'UserFacingError'; }
}
/** A span of a subtitle line, in UTF-16 offsets. `word` = the dictionary knows it. */
export interface Segment { start: number; end: number; word: boolean; ruby?: Ruby[]; name?: true } // ruby: likely readings of its kanji; name: a name that is not in the word dictionary
