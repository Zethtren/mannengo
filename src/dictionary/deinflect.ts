/*
 * Copyright (C) 2024-2026  Yomitan Authors
 * Copyright (C) 2026  Mannengo contributors
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License as published by
 * the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.
 *
 * This program is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
 * GNU General Public License for more details.
 *
 * You should have received a copy of the GNU General Public License
 * along with this program.  If not, see <https://www.gnu.org/licenses/>.
 */

/*
 * Port of Yomitan's ext/js/language/language-transformer.js (LanguageTransformer:
 * condition bit flags, transform(), conditionsMatch()) applied to the Japanese
 * tables in ./japaneseTransforms.ts (from ext/js/language/ja/japanese-transforms.js).
 * Source: github.com/yomidevs/yomitan @ 93f66dd291bf3ed82a8841ed3cc8bc12c7141f0b.
 */

import { japaneseTransforms, type Condition } from './japaneseTransforms';

export interface Deinflection {
  term: string;
  /** Transform ids, innermost (closest to the dictionary form) first, e.g. ['negative', '-た']. */
  reasons: string[];
  /** Condition bit flags the dictionary entry's POS must intersect; 0 = no constraint. */
  conditions: number;
}

// ---- Condition flags (Yomitan LanguageTransformer._getConditionFlagsMap) ----

function buildConditionFlags(): Map<string, number> {
  const flagsMap = new Map<string, number>();
  let targets = Object.entries(japaneseTransforms.conditions);
  let next = 0;
  while (targets.length > 0) {
    const deferred: typeof targets = [];
    for (const [type, { subConditions }] of targets) {
      if (!subConditions) {
        if (next >= 32) throw new Error('Maximum number of conditions was exceeded');
        flagsMap.set(type, 1 << next++);
        continue;
      }
      const sub = flagsStrict(flagsMap, subConditions);
      if (sub === null) deferred.push([type, japaneseTransforms.conditions[type as Condition]]);
      else flagsMap.set(type, sub);
    }
    if (deferred.length === targets.length) throw new Error('Cycle in subConditions');
    targets = deferred;
  }
  return flagsMap;
}

function flagsStrict(map: ReadonlyMap<string, number>, types: readonly string[]): number | null {
  let flags = 0;
  for (const t of types) {
    const f = map.get(t);
    if (f === undefined) return null;
    flags |= f;
  }
  return flags;
}

export const CONDITION_FLAGS: ReadonlyMap<string, number> = buildConditionFlags();

interface CompiledRule { isInflected: RegExp; deinflect: (t: string) => string; conditionsIn: number; conditionsOut: number }
interface CompiledTransform { id: string; heuristic: RegExp; rules: CompiledRule[] }

const TRANSFORMS: CompiledTransform[] = Object.entries(japaneseTransforms.transforms).map(([id, t]) => ({
  id,
  heuristic: new RegExp(t.rules.map((r) => r.isInflected.source).join('|')),
  rules: t.rules.map((r, j) => {
    const conditionsIn = flagsStrict(CONDITION_FLAGS, r.conditionsIn);
    const conditionsOut = flagsStrict(CONDITION_FLAGS, r.conditionsOut);
    if (conditionsIn === null || conditionsOut === null) throw new Error(`Invalid conditions for transform ${id}.rules[${j}]`);
    return { isInflected: r.isInflected, deinflect: r.deinflect, conditionsIn, conditionsOut };
  }),
}));

/** Yomitan LanguageTransformer.conditionsMatch: 0 means "anything goes". */
export function conditionsMatch(current: number, next: number): boolean {
  return current === 0 || (current & next) !== 0;
}

// ---- POS mapping: JMdict sense POS → Yomitan dictionary-form condition ----

/**
 * JMdict part-of-speech → condition. Keys are both the JMdict entity codes and their
 * expanded descriptions (what jmdict-simplified's `tags` map turns them into), lowercased.
 * Only dictionary-form conditions (isDictionaryForm) appear here.
 */
const POS_CONDITION_TABLE: [Condition, string, string][] = [
  // [condition, JMdict code, JMdict entity description]
  ['v1', 'v1', 'Ichidan verb'],
  ['v1', 'v1-s', 'Ichidan verb - kureru special class'],
  ['v5', 'v5aru', 'Godan verb - -aru special class'],
  ['v5', 'v5b', "Godan verb with 'bu' ending"],
  ['v5', 'v5g', "Godan verb with 'gu' ending"],
  ['v5', 'v5k', "Godan verb with 'ku' ending"],
  ['v5', 'v5k-s', 'Godan verb - Iku/Yuku special class'],
  ['v5', 'v5m', "Godan verb with 'mu' ending"],
  ['v5', 'v5n', "Godan verb with 'nu' ending"],
  ['v5', 'v5r', "Godan verb with 'ru' ending"],
  ['v5', 'v5r-i', "Godan verb with 'ru' ending (irregular verb)"],
  ['v5', 'v5s', "Godan verb with 'su' ending"],
  ['v5', 'v5t', "Godan verb with 'tsu' ending"],
  ['v5', 'v5u', "Godan verb with 'u' ending"],
  ['v5', 'v5u-s', "Godan verb with 'u' ending (special class)"],
  ['v5', 'v5uru', 'Godan verb - Uru old class verb (old form of Eru)'],
  ['vk', 'vk', 'Kuru verb - special class'],
  ['vs', 'vs', 'noun or participle which takes the aux. verb suru'],
  ['vs', 'vs-i', 'suru verb - included'],
  ['vs', 'vs-s', 'suru verb - special class'],
  ['vz', 'vz', 'Ichidan verb - zuru verb (alternative form of -jiru verbs)'],
  ['adj-i', 'adj-i', 'adjective (keiyoushi)'],
  ['adj-i', 'adj-ix', 'adjective (keiyoushi) - yoi/ii class'],
  ['adj-na', 'adj-na', 'adjectival nouns or quasi-adjectives (keiyodoshi)'],
];

const POS_TO_CONDITION = new Map<string, Condition>();
for (const [cond, code, desc] of POS_CONDITION_TABLE) {
  POS_TO_CONDITION.set(code.toLowerCase(), cond);
  POS_TO_CONDITION.set(normalisePos(desc), cond);
}

function normalisePos(pos: string): string {
  return pos.trim().toLowerCase().replace(/[‘’`]/g, "'").replace(/\s+/g, ' ');
}

function conditionForPos(pos: string): Condition | undefined {
  const key = normalisePos(pos);
  const hit = POS_TO_CONDITION.get(key);
  if (hit) return hit;
  // Unknown Godan variants (description wording drifts between JMdict releases).
  if (key.startsWith('godan verb')) return 'v5';
  return undefined;
}

/** Condition flags for a set of JMdict POS strings (codes or expanded descriptions). */
export function conditionFlagsForPos(partsOfSpeech: Iterable<string>): number {
  let flags = 0;
  for (const pos of partsOfSpeech) {
    const cond = conditionForPos(pos);
    if (cond) flags |= CONDITION_FLAGS.get(cond) ?? 0;
  }
  return flags;
}

// ---- Deinflection (Yomitan LanguageTransformer.transform) ----

interface Frame { transform: string; ruleIndex: number; text: string }

/**
 * All candidate dictionary forms for `text`, including `text` itself with no reasons.
 * Candidates must later be validated against entry POS via `conditionsMatch(c.conditions, conditionFlagsForPos(pos))`.
 */
export function deinflect(text: string): Deinflection[] {
  const results: { text: string; conditions: number; trace: Frame[] }[] = [{ text, conditions: 0, trace: [] }];
  for (let i = 0; i < results.length; i++) {
    const { text: cur, conditions, trace } = results[i];
    for (const transform of TRANSFORMS) {
      if (!transform.heuristic.test(cur)) continue;
      transform.rules.forEach((rule, j) => {
        if (!conditionsMatch(conditions, rule.conditionsIn)) return;
        if (!rule.isInflected.test(cur)) return;
        if (trace.some((f) => f.transform === transform.id && f.ruleIndex === j && f.text === cur)) return; // cycle
        results.push({
          text: rule.deinflect(cur),
          conditions: rule.conditionsOut,
          trace: [{ transform: transform.id, ruleIndex: j, text: cur }, ...trace],
        });
      });
    }
  }
  return results.map((r) => ({ term: r.text, reasons: r.trace.map((f) => f.transform), conditions: r.conditions }));
}
