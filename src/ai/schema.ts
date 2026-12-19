import { z } from 'zod';

/**
 * `senseIndex` is a 0-based index into the senses of ALL dictionary entries
 * flattened in order (entry 0's senses first, then entry 1's, ...). The prompt
 * numbers senses the same way. Out-of-range values are normalised to null by enrich().
 */
export const enrichSchema = z.object({
  senseIndex: z.number().int().nullable(),
  gloss: z.string(),
  correctedSentence: z.string().nullable(),
  nuance: z.string(),
  jaDefinition: z.string().nullable(),
  imageQuery: z.string(),
});

/** JSON Schema (OpenAI strict-compatible: all keys required, nullable via type arrays). */
export const enrichJsonSchema = {
  type: 'object',
  properties: {
    senseIndex: { type: ['integer', 'null'], description: 'Index of the best-fitting numbered sense, or null' },
    gloss: { type: 'string', description: 'English gloss, at most 12 words' },
    correctedSentence: { type: ['string', 'null'], description: 'Corrected sentence only if audio clearly differs from subtitle' },
    nuance: { type: 'string', description: '1-2 English sentences on nuance/usage here' },
    jaDefinition: { type: ['string', 'null'], description: 'Plain Japanese definition, at most 40 characters' },
    imageQuery: { type: 'string', description: 'Short English image-search query' },
  },
  required: ['senseIndex', 'gloss', 'correctedSentence', 'nuance', 'jaDefinition', 'imageQuery'],
  additionalProperties: false,
};
