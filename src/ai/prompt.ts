import type { BuiltPrompt, EnrichRequest } from './connector';
import { enrichJsonSchema } from './schema';

const SYSTEM = `You help a Japanese learner build a sentence-mining flashcard.
Reply with a single JSON object only, with exactly these keys:
- senseIndex: integer index of the numbered dictionary sense that fits this context, or null if none fits
- gloss: English gloss for the word as used here, at most 12 words
- correctedSentence: corrected sentence ONLY if the audio clearly differs from the subtitle, otherwise null
- nuance: 1-2 English sentences on nuance/usage in this context
- jaDefinition: plain Japanese definition of at most 40 characters, or null if not requested
- imageQuery: short English image-search query depicting the word's meaning in this scene`;

export function buildPrompt(req: EnrichRequest, includeAudio: boolean): BuiltPrompt {
  let n = 0;
  const senses = req.entries
    .flatMap((e) => e.senses.map((s) => `${n++}. ${s.glosses.join('; ')}${s.pos.length ? ` [${s.pos.join(', ')}]` : ''}`))
    .join('\n');
  const title = [req.media.showTitle, req.media.episodeTitle].filter(Boolean).join(' - ');
  const user = [
    `Source: ${title}`,
    `Word: ${req.word} (${req.reading})`,
    `Senses (numbered):\n${senses || '(none)'}`,
    `Context before:\n${req.before.map((c) => c.text).join('\n') || '(none)'}`,
    `Subtitle sentence: ${req.sentence}`,
    `Context after:\n${req.after.map((c) => c.text).join('\n') || '(none)'}`,
    includeAudio && req.audio ? 'The audio of the sentence is attached.' : '',
    `jaDefinition requested: ${req.needJaDefinition ? 'yes' : 'no (use null)'}`,
  ].filter(Boolean).join('\n\n');
  return { system: SYSTEM, user, audio: includeAudio ? req.audio : undefined, jsonSchema: enrichJsonSchema };
}
