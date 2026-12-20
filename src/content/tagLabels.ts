import { JMDICT_TAGS } from './jmdictTags';

// Short, learner-friendly labels for JMdict tags (senses store the long descriptions). Codes
// without an override show the JMdict code itself (like Yomitan); the full text is the tooltip.
const FRIENDLY: Record<string, string> = {
  n: 'noun', 'n-pr': 'proper noun', 'n-suf': 'noun suffix', 'n-pref': 'noun prefix', 'n-adv': 'adverbial noun', 'n-t': 'temporal noun',
  adv: 'adverb', 'adv-to': 'adverb (と)', vs: 'suru verb', 'vs-i': 'suru verb', 'vs-s': 'suru verb (special)', vk: 'kuru verb',
  v1: 'ichidan verb', 'v1-s': 'ichidan verb (special)', vt: 'transitive', vi: 'intransitive', 'v5k-s': 'godan verb (行く)',
  'adj-i': 'i-adjective', 'adj-ix': 'i-adjective (よい)', 'adj-na': 'na-adjective', 'adj-no': 'の-adjective', 'adj-pn': 'pre-noun adjectival',
  'adj-t': 'たる-adjective', 'adj-f': 'pre-noun', aux: 'auxiliary', 'aux-v': 'auxiliary verb', 'aux-adj': 'auxiliary adjective',
  conj: 'conjunction', cop: 'copula', ctr: 'counter', exp: 'expression', int: 'interjection', num: 'numeric', pn: 'pronoun',
  pref: 'prefix', suf: 'suffix', prt: 'particle', unc: 'unclassified',
  uk: 'usually kana', 'on-mim': 'onomatopoeia', abbr: 'abbreviation', col: 'colloquial', arch: 'archaic', obs: 'obsolete',
  rare: 'rare', hon: 'honorific', hum: 'humble', pol: 'polite', fam: 'familiar', male: 'male speech', fem: 'female speech',
  sl: 'slang', vulg: 'vulgar', derog: 'derogatory', joc: 'jocular', id: 'idiom', yoji: 'four-character idiom',
  poet: 'poetic', form: 'formal', chn: "children's language", sens: 'sensitive', dated: 'dated', hist: 'historical', proverb: 'proverb',
};
for (let i = 1; i <= 9; i++) FRIENDLY[`v5${'ubgkmnrst'[i - 1]}`] = 'godan verb';
Object.assign(FRIENDLY, { v5u: 'godan verb', v5r: 'godan verb', 'v5r-i': 'godan verb (irregular)', 'v5aru': 'godan verb (-aru)', 'v5u-s': 'godan verb (special)' });

const CODE_OF = new Map(Object.entries(JMDICT_TAGS).map(([code, desc]) => [desc, code]));

/** Short label for a stored tag description; unknown descriptions are returned unchanged. */
export function tagLabel(description: string): string {
  const code = CODE_OF.get(description);
  return code === undefined ? description : (FRIENDLY[code] ?? code);
}

/** JPDB rank → a word learners can read. */
export function freqBand(rank: number): string {
  if (rank <= 1500) return 'very common';
  if (rank <= 5000) return 'common';
  if (rank <= 15000) return 'less common';
  if (rank <= 40000) return 'uncommon';
  return 'rare';
}
