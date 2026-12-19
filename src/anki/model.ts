import { CARD_CSS } from './cardCss';

export const MODEL_NAME = 'Kotoba Mine';
export const FIELD_NAMES = [
  'Word', 'Reading', 'PitchAccent', 'DefinitionEN', 'DefinitionJA', 'Sentence',
  'SentenceContext', 'Image', 'Audio', 'AIDefinition', 'AINotes', 'Source',
] as const;

const FRONT = `<div class="word">{{Word}}</div>
<div class="sentence">{{Sentence}}</div>`;

const BACK = `{{FrontSide}}
<hr id="answer">
<div class="reading">{{Reading}} {{PitchAccent}}</div>
<div class="section">{{DefinitionEN}}</div>
{{#DefinitionJA}}<div class="section">{{DefinitionJA}}</div>{{/DefinitionJA}}
{{#AIDefinition}}<div class="section ai">{{AIDefinition}}</div>{{/AIDefinition}}
{{#AINotes}}<div class="section ai">{{AINotes}}</div>{{/AINotes}}
<div>{{Image}}</div>
<div>{{Audio}}</div>
<div class="context">{{SentenceContext}}</div>
<div class="source">{{Source}}</div>`;

export const MODEL_DEF = {
  modelName: MODEL_NAME,
  inOrderFields: [...FIELD_NAMES],
  css: CARD_CSS,
  isCloze: false,
  cardTemplates: [{ Name: 'Recognition', Front: FRONT, Back: BACK }],
};
