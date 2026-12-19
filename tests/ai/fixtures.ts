import type { EnrichRequest } from '../../src/ai/connector';
export const req: EnrichRequest = {
  word: '食べる', reading: 'たべる',
  entries: [
    { id: 1, headword: '食べる', reading: 'たべる', senses: [{ pos: ['v1'], glosses: ['to eat'], misc: [] }, { pos: ['v1'], glosses: ['to live on'], misc: [] }], definitionsJa: [], pitch: [2], common: true },
    { id: 2, headword: '食べる', reading: 'たべる', senses: [{ pos: ['v1'], glosses: ['to consume'], misc: [] }], definitionsJa: [], pitch: [], common: false },
  ],
  sentence: '今日は寿司を食べる',
  before: [{ start: 0, end: 1, text: 'BEFORE-LINE-1' }],
  after: [{ start: 2, end: 3, text: 'AFTER-LINE-1' }],
  media: { site: 'youtube', url: 'https://youtube.com/x', showTitle: 'Show' },
  audio: { base64: 'QUJD', mime: 'audio/wav' },
  needJaDefinition: true,
};
export const ok = { senseIndex: 0, gloss: 'to eat', correctedSentence: null, nuance: 'Plain.', jaDefinition: '食物を口に入れる', imageQuery: 'eating sushi' };
