/*
 * Copyright (C) 2023-2026  Yomitan Authors
 * Copyright (C) 2020-2022  Yomichan Authors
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

// Test data copied verbatim from github.com/yomidevs/yomitan @ 93f66dd291bf3ed82a8841ed3cc8bc12c7141f0b,
// test/japanese-util.test.js. Keep it verbatim: our own cases go in tests/dictionary/yomitan.test.ts.

type Seg = { text: string; reading: string };

export const katakanaToHiragana: [string, string, boolean?][] = [
    ['かたかな', 'かたかな'],
    ['ひらがな', 'ひらがな'],
    ['カタカナ', 'かたかな'],
    ['ヒラガナ', 'ひらがな'],
    ['カタカナかたかな', 'かたかなかたかな'],
    ['ヒラガナひらがな', 'ひらがなひらがな'],
    ['chikaraちからチカラ力', 'chikaraちからちから力'],
    ['katakana', 'katakana'],
    ['hiragana', 'hiragana'],
    ['カーナー', 'かあなあ'],
    ['カーナー', 'かーなー', true],
];

export const halfWidth: [string, string][] = [
    ['0123456789', '0123456789'],
    ['abcdefghij', 'abcdefghij'],
    ['カタカナ', 'カタカナ'],
    ['ひらがな', 'ひらがな'],
    ['ｶｷ', 'カキ'],
    ['ｶﾞｷ', 'ガキ'],
    ['ﾆﾎﾝ', 'ニホン'],
    ['ﾆｯﾎﾟﾝ', 'ニッポン'],
];

export const furigana: [[string, string], Seg[]][] = [
    [
        ['有り難う', 'ありがとう'],
        [
            {text: '有', reading: 'あ'},
            {text: 'り', reading: ''},
            {text: '難', reading: 'がと'},
            {text: 'う', reading: ''},
        ],
    ],
    [
        ['方々', 'かたがた'],
        [
            {text: '方々', reading: 'かたがた'},
        ],
    ],
    [
        ['お祝い', 'おいわい'],
        [
            {text: 'お', reading: ''},
            {text: '祝', reading: 'いわ'},
            {text: 'い', reading: ''},
        ],
    ],
    [
        ['美味しい', 'おいしい'],
        [
            {text: '美味', reading: 'おい'},
            {text: 'しい', reading: ''},
        ],
    ],
    [
        ['食べ物', 'たべもの'],
        [
            {text: '食', reading: 'た'},
            {text: 'べ', reading: ''},
            {text: '物', reading: 'もの'},
        ],
    ],
    [
        ['試し切り', 'ためしぎり'],
        [
            {text: '試', reading: 'ため'},
            {text: 'し', reading: ''},
            {text: '切', reading: 'ぎ'},
            {text: 'り', reading: ''},
        ],
    ],
    // Ambiguous
    [
        ['飼い犬', 'かいいぬ'],
        [
            {text: '飼い犬', reading: 'かいいぬ'},
        ],
    ],
    [
        ['長い間', 'ながいあいだ'],
        [
            {text: '長い間', reading: 'ながいあいだ'},
        ],
    ],
    // Same/empty reading
    [
        ['飼い犬', ''],
        [
            {text: '飼い犬', reading: ''},
        ],
    ],
    [
        ['かいいぬ', 'かいいぬ'],
        [
            {text: 'かいいぬ', reading: ''},
        ],
    ],
    [
        ['かいぬ', 'かいぬ'],
        [
            {text: 'かいぬ', reading: ''},
        ],
    ],
    // Misc
    [
        ['月', 'か'],
        [
            {text: '月', reading: 'か'},
        ],
    ],
    [
        ['月', 'カ'],
        [
            {text: '月', reading: 'カ'},
        ],
    ],
    // Mismatched kana readings
    [
        ['有り難う', 'アリガトウ'],
        [
            {text: '有', reading: 'ア'},
            {text: 'り', reading: 'リ'},
            {text: '難', reading: 'ガト'},
            {text: 'う', reading: 'ウ'},
        ],
    ],
    [
        ['ありがとう', 'アリガトウ'],
        [
            {text: 'ありがとう', reading: 'アリガトウ'},
        ],
    ],
    // Mismatched kana readings (real examples)
    [
        ['カ月', 'かげつ'],
        [
            {text: 'カ', reading: 'か'},
            {text: '月', reading: 'げつ'},
        ],
    ],
    [
        ['序ノ口', 'じょのくち'],
        [
            {text: '序', reading: 'じょ'},
            {text: 'ノ', reading: 'の'},
            {text: '口', reading: 'くち'},
        ],
    ],
    [
        ['スズメの涙', 'すずめのなみだ'],
        [
            {text: 'スズメ', reading: 'すずめ'},
            {text: 'の', reading: ''},
            {text: '涙', reading: 'なみだ'},
        ],
    ],
    [
        ['二カ所', 'にかしょ'],
        [
            {text: '二', reading: 'に'},
            {text: 'カ', reading: 'か'},
            {text: '所', reading: 'しょ'},
        ],
    ],
    [
        ['八ツ橋', 'やつはし'],
        [
            {text: '八', reading: 'や'},
            {text: 'ツ', reading: 'つ'},
            {text: '橋', reading: 'はし'},
        ],
    ],
    [
        ['八ツ橋', 'やつはし'],
        [
            {text: '八', reading: 'や'},
            {text: 'ツ', reading: 'つ'},
            {text: '橋', reading: 'はし'},
        ],
    ],
    [
        ['一カ月', 'いっかげつ'],
        [
            {text: '一', reading: 'いっ'},
            {text: 'カ', reading: 'か'},
            {text: '月', reading: 'げつ'},
        ],
    ],
    [
        ['一カ所', 'いっかしょ'],
        [
            {text: '一', reading: 'いっ'},
            {text: 'カ', reading: 'か'},
            {text: '所', reading: 'しょ'},
        ],
    ],
    [
        ['カ所', 'かしょ'],
        [
            {text: 'カ', reading: 'か'},
            {text: '所', reading: 'しょ'},
        ],
    ],
    [
        ['数カ月', 'すうかげつ'],
        [
            {text: '数', reading: 'すう'},
            {text: 'カ', reading: 'か'},
            {text: '月', reading: 'げつ'},
        ],
    ],
    [
        ['くノ一', 'くのいち'],
        [
            {text: 'く', reading: ''},
            {text: 'ノ', reading: 'の'},
            {text: '一', reading: 'いち'},
        ],
    ],
    [
        ['くノ一', 'くのいち'],
        [
            {text: 'く', reading: ''},
            {text: 'ノ', reading: 'の'},
            {text: '一', reading: 'いち'},
        ],
    ],
    [
        ['数カ国', 'すうかこく'],
        [
            {text: '数', reading: 'すう'},
            {text: 'カ', reading: 'か'},
            {text: '国', reading: 'こく'},
        ],
    ],
    [
        ['数カ所', 'すうかしょ'],
        [
            {text: '数', reading: 'すう'},
            {text: 'カ', reading: 'か'},
            {text: '所', reading: 'しょ'},
        ],
    ],
    [
        ['壇ノ浦の戦い', 'だんのうらのたたかい'],
        [
            {text: '壇', reading: 'だん'},
            {text: 'ノ', reading: 'の'},
            {text: '浦', reading: 'うら'},
            {text: 'の', reading: ''},
            {text: '戦', reading: 'たたか'},
            {text: 'い', reading: ''},
        ],
    ],
    [
        ['壇ノ浦の戦', 'だんのうらのたたかい'],
        [
            {text: '壇', reading: 'だん'},
            {text: 'ノ', reading: 'の'},
            {text: '浦', reading: 'うら'},
            {text: 'の', reading: ''},
            {text: '戦', reading: 'たたかい'},
        ],
    ],
    [
        ['序ノ口格', 'じょのくちかく'],
        [
            {text: '序', reading: 'じょ'},
            {text: 'ノ', reading: 'の'},
            {text: '口格', reading: 'くちかく'},
        ],
    ],
    [
        ['二カ国語', 'にかこくご'],
        [
            {text: '二', reading: 'に'},
            {text: 'カ', reading: 'か'},
            {text: '国語', reading: 'こくご'},
        ],
    ],
    [
        ['カ国', 'かこく'],
        [
            {text: 'カ', reading: 'か'},
            {text: '国', reading: 'こく'},
        ],
    ],
    [
        ['カ国語', 'かこくご'],
        [
            {text: 'カ', reading: 'か'},
            {text: '国語', reading: 'こくご'},
        ],
    ],
    [
        ['壇ノ浦の合戦', 'だんのうらのかっせん'],
        [
            {text: '壇', reading: 'だん'},
            {text: 'ノ', reading: 'の'},
            {text: '浦', reading: 'うら'},
            {text: 'の', reading: ''},
            {text: '合戦', reading: 'かっせん'},
        ],
    ],
    [
        ['一タ偏', 'いちたへん'],
        [
            {text: '一', reading: 'いち'},
            {text: 'タ', reading: 'た'},
            {text: '偏', reading: 'へん'},
        ],
    ],
    [
        ['ル又', 'るまた'],
        [
            {text: 'ル', reading: 'る'},
            {text: '又', reading: 'また'},
        ],
    ],
    [
        ['ノ木偏', 'のぎへん'],
        [
            {text: 'ノ', reading: 'の'},
            {text: '木偏', reading: 'ぎへん'},
        ],
    ],
    [
        ['一ノ貝', 'いちのかい'],
        [
            {text: '一', reading: 'いち'},
            {text: 'ノ', reading: 'の'},
            {text: '貝', reading: 'かい'},
        ],
    ],
    [
        ['虎ノ門事件', 'とらのもんじけん'],
        [
            {text: '虎', reading: 'とら'},
            {text: 'ノ', reading: 'の'},
            {text: '門事件', reading: 'もんじけん'},
        ],
    ],
    [
        ['教育ニ関スル勅語', 'きょういくにかんするちょくご'],
        [
            {text: '教育', reading: 'きょういく'},
            {text: 'ニ', reading: 'に'},
            {text: '関', reading: 'かん'},
            {text: 'スル', reading: 'する'},
            {text: '勅語', reading: 'ちょくご'},
        ],
    ],
    [
        ['二カ年', 'にかねん'],
        [
            {text: '二', reading: 'に'},
            {text: 'カ', reading: 'か'},
            {text: '年', reading: 'ねん'},
        ],
    ],
    [
        ['三カ年', 'さんかねん'],
        [
            {text: '三', reading: 'さん'},
            {text: 'カ', reading: 'か'},
            {text: '年', reading: 'ねん'},
        ],
    ],
    [
        ['四カ年', 'よんかねん'],
        [
            {text: '四', reading: 'よん'},
            {text: 'カ', reading: 'か'},
            {text: '年', reading: 'ねん'},
        ],
    ],
    [
        ['五カ年', 'ごかねん'],
        [
            {text: '五', reading: 'ご'},
            {text: 'カ', reading: 'か'},
            {text: '年', reading: 'ねん'},
        ],
    ],
    [
        ['六カ年', 'ろっかねん'],
        [
            {text: '六', reading: 'ろっ'},
            {text: 'カ', reading: 'か'},
            {text: '年', reading: 'ねん'},
        ],
    ],
    [
        ['七カ年', 'ななかねん'],
        [
            {text: '七', reading: 'なな'},
            {text: 'カ', reading: 'か'},
            {text: '年', reading: 'ねん'},
        ],
    ],
    [
        ['八カ年', 'はちかねん'],
        [
            {text: '八', reading: 'はち'},
            {text: 'カ', reading: 'か'},
            {text: '年', reading: 'ねん'},
        ],
    ],
    [
        ['九カ年', 'きゅうかねん'],
        [
            {text: '九', reading: 'きゅう'},
            {text: 'カ', reading: 'か'},
            {text: '年', reading: 'ねん'},
        ],
    ],
    [
        ['十カ年', 'じゅうかねん'],
        [
            {text: '十', reading: 'じゅう'},
            {text: 'カ', reading: 'か'},
            {text: '年', reading: 'ねん'},
        ],
    ],
    [
        ['鏡ノ間', 'かがみのま'],
        [
            {text: '鏡', reading: 'かがみ'},
            {text: 'ノ', reading: 'の'},
            {text: '間', reading: 'ま'},
        ],
    ],
    [
        ['鏡ノ間', 'かがみのま'],
        [
            {text: '鏡', reading: 'かがみ'},
            {text: 'ノ', reading: 'の'},
            {text: '間', reading: 'ま'},
        ],
    ],
    [
        ['ページ違反', 'ぺーじいはん'],
        [
            {text: 'ペ', reading: 'ぺ'},
            {text: 'ー', reading: ''},
            {text: 'ジ', reading: 'じ'},
            {text: '違反', reading: 'いはん'},
        ],
    ],
    // Mismatched kana
    [
        ['サボる', 'サボル'],
        [
            {text: 'サボ', reading: ''},
            {text: 'る', reading: 'ル'},
        ],
    ],
    // Reading starts with term, but has remainder characters
    [
        ['シック', 'シック・ビルしょうこうぐん'],
        [
            {text: 'シック', reading: 'シック・ビルしょうこうぐん'},
        ],
    ],
    // Kanji distribution tests
    [
        ['逸らす', 'そらす'],
        [
            {text: '逸', reading: 'そ'},
            {text: 'らす', reading: ''},
        ],
    ],
    [
        ['逸らす', 'そらす'],
        [
            {text: '逸', reading: 'そ'},
            {text: 'らす', reading: ''},
        ],
    ],
];

export const emphatic: [[string, boolean], string][] = [
    [['かこい', false], 'かこい'],
    [['かこい', true], 'かこい'],
    [['かっこい', false], 'かっこい'],
    [['かっこい', true], 'かこい'],
    [['かっっこい', false], 'かっこい'],
    [['かっっこい', true], 'かこい'],
    [['かっっっこい', false], 'かっこい'],
    [['かっっっこい', true], 'かこい'],

    [['すごい', false], 'すごい'],
    [['すごい', true], 'すごい'],
    [['すごーい', false], 'すごーい'],
    [['すごーい', true], 'すごい'],
    [['すごーーい', false], 'すごーい'],
    [['すごーーい', true], 'すごい'],
    [['すっごーい', false], 'すっごーい'],
    [['すっごーい', true], 'すごい'],
    [['すっっごーーい', false], 'すっごーい'],
    [['すっっごーーい', true], 'すごい'],

    [['こい', false], 'こい'],
    [['こい', true], 'こい'],
    [['っこい', false], 'っこい'],
    [['っこい', true], 'っこい'],
    [['っっこい', false], 'っっこい'],
    [['っっこい', true], 'っっこい'],
    [['っっっこい', false], 'っっっこい'],
    [['っっっこい', true], 'っっっこい'],
    [['こいっ', false], 'こいっ'],
    [['こいっ', true], 'こいっ'],
    [['こいっっ', false], 'こいっっ'],
    [['こいっっ', true], 'こいっっ'],
    [['こいっっっ', false], 'こいっっっ'],
    [['こいっっっ', true], 'こいっっっ'],
    [['っこいっ', false], 'っこいっ'],
    [['っこいっ', true], 'っこいっ'],
    [['っっこいっっ', false], 'っっこいっっ'],
    [['っっこいっっ', true], 'っっこいっっ'],
    [['っっっこいっっっ', false], 'っっっこいっっっ'],
    [['っっっこいっっっ', true], 'っっっこいっっっ'],

    [['', false], ''],
    [['', true], ''],
    [['っ', false], 'っ'],
    [['っ', true], 'っ'],
    [['っっ', false], 'っっ'],
    [['っっ', true], 'っっ'],
    [['っっっ', false], 'っっっ'],
    [['っっっ', true], 'っっっ'],

    [['っーッかっこいいっーッ', false], 'っーッかっこいいっーッ'],
    [['っーッかっこいいっーッ', true], 'っーッかこいいっーッ'],
    [['っっーーッッかっこいいっっーーッッ', false], 'っっーーッッかっこいいっっーーッッ'],
    [['っっーーッッかっこいいっっーーッッ', true], 'っっーーッッかこいいっっーーッッ'],

    [['っーッ', false], 'っーッ'],
    [['っーッ', true], 'っーッ'],
    [['っっーーッッ', false], 'っっーーッッ'],
    [['っっーーッッ', true], 'っっーーッッ'],
];

export const moraPitchHigh: [[number, number], boolean][] = [
    [[0, 0], false],
    [[1, 0], true],
    [[2, 0], true],
    [[3, 0], true],

    [[0, 1], true],
    [[1, 1], false],
    [[2, 1], false],
    [[3, 1], false],

    [[0, 2], false],
    [[1, 2], true],
    [[2, 2], false],
    [[3, 2], false],

    [[0, 3], false],
    [[1, 3], true],
    [[2, 3], true],
    [[3, 3], false],

    [[0, 4], false],
    [[1, 4], true],
    [[2, 4], true],
    [[3, 4], true],
];

export const kanaMorae: [string, string[]][] = [
    ['かこ', ['か', 'こ']],
    ['かっこ', ['か', 'っ', 'こ']],
    ['カコ', ['カ', 'コ']],
    ['カッコ', ['カ', 'ッ', 'コ']],
    ['コート', ['コ', 'ー', 'ト']],
    ['ちゃんと', ['ちゃ', 'ん', 'と']],
    ['とうきょう', ['と', 'う', 'きょ', 'う']],
    ['ぎゅう', ['ぎゅ', 'う']],
    ['ディスコ', ['ディ', 'ス', 'コ']],
];

export const combiningDakuten: [string, string][] = [
    ['か\u3099', 'が'],
    ['き\u3099', 'ぎ'],
    ['く\u3099', 'ぐ'],
    ['け\u3099', 'げ'],
    ['こ\u3099', 'ご'],
    ['さ\u3099', 'ざ'],
    ['し\u3099', 'じ'],
    ['す\u3099', 'ず'],
    ['せ\u3099', 'ぜ'],
    ['そ\u3099', 'ぞ'],
    ['た\u3099', 'だ'],
    ['ち\u3099', 'ぢ'],
    ['つ\u3099', 'づ'],
    ['て\u3099', 'で'],
    ['と\u3099', 'ど'],
    ['は\u3099', 'ば'],
    ['ひ\u3099', 'び'],
    ['ふ\u3099', 'ぶ'],
    ['へ\u3099', 'べ'],
    ['ほ\u3099', 'ぼ'],
    ['カ\u3099', 'ガ'],
    ['キ\u3099', 'ギ'],
    ['ク\u3099', 'グ'],
    ['ケ\u3099', 'ゲ'],
    ['コ\u3099', 'ゴ'],
    ['サ\u3099', 'ザ'],
    ['シ\u3099', 'ジ'],
    ['ス\u3099', 'ズ'],
    ['セ\u3099', 'ゼ'],
    ['ソ\u3099', 'ゾ'],
    ['タ\u3099', 'ダ'],
    ['チ\u3099', 'ヂ'],
    ['ツ\u3099', 'ヅ'],
    ['テ\u3099', 'デ'],
    ['ト\u3099', 'ド'],
    ['ハ\u3099', 'バ'],
    ['ヒ\u3099', 'ビ'],
    ['フ\u3099', 'ブ'],
    ['ヘ\u3099', 'ベ'],
    ['ホ\u3099', 'ボ'],
];

export const combiningHandakuten: [string, string][] = [
    ['は\u309A', 'ぱ'],
    ['ひ\u309A', 'ぴ'],
    ['ふ\u309A', 'ぷ'],
    ['へ\u309A', 'ぺ'],
    ['ほ\u309A', 'ぽ'],
    ['ハ\u309A', 'パ'],
    ['ヒ\u309A', 'ピ'],
    ['フ\u309A', 'プ'],
    ['ヘ\u309A', 'ペ'],
    ['ホ\u309A', 'ポ'],
];

export const combiningIgnored: [string, string][] = [
    ['な\u3099', 'な\u3099'],
    ['な\u309A', 'な\u309A'],
    ['に\u3099', 'に\u3099'],
    ['に\u309A', 'に\u309A'],
    ['ぬ\u3099', 'ぬ\u3099'],
    ['ぬ\u309A', 'ぬ\u309A'],
    ['ね\u3099', 'ね\u3099'],
    ['ね\u309A', 'ね\u309A'],
    ['の\u3099', 'の\u3099'],
    ['の\u309A', 'の\u309A'],
    ['ま\u3099', 'ま\u3099'],
    ['ま\u309A', 'ま\u309A'],
    ['み\u3099', 'み\u3099'],
    ['み\u309A', 'み\u309A'],
    ['む\u3099', 'む\u3099'],
    ['む\u309A', 'む\u309A'],
    ['め\u3099', 'め\u3099'],
    ['め\u309A', 'め\u309A'],
    ['も\u3099', 'も\u3099'],
    ['も\u309A', 'も\u309A'],
    ['ゃ\u3099', 'ゃ\u3099'],
    ['ゃ\u309A', 'ゃ\u309A'],
    ['や\u3099', 'や\u3099'],
    ['や\u309A', 'や\u309A'],
    ['ゅ\u3099', 'ゅ\u3099'],
    ['ゅ\u309A', 'ゅ\u309A'],
    ['ゆ\u3099', 'ゆ\u3099'],
    ['ゆ\u309A', 'ゆ\u309A'],
    ['ょ\u3099', 'ょ\u3099'],
    ['ょ\u309A', 'ょ\u309A'],
    ['よ\u3099', 'よ\u3099'],
    ['よ\u309A', 'よ\u309A'],
    ['ら\u3099', 'ら\u3099'],
    ['ら\u309A', 'ら\u309A'],
    ['り\u3099', 'り\u3099'],
    ['り\u309A', 'り\u309A'],
    ['る\u3099', 'る\u3099'],
    ['る\u309A', 'る\u309A'],
    ['れ\u3099', 'れ\u3099'],
    ['れ\u309A', 'れ\u309A'],
    ['ろ\u3099', 'ろ\u3099'],
    ['ろ\u309A', 'ろ\u309A'],
    ['ゎ\u3099', 'ゎ\u3099'],
    ['ゎ\u309A', 'ゎ\u309A'],
    ['わ\u3099', 'わ\u3099'],
    ['わ\u309A', 'わ\u309A'],
    ['ゐ\u3099', 'ゐ\u3099'],
    ['ゐ\u309A', 'ゐ\u309A'],
    ['ゑ\u3099', 'ゑ\u3099'],
    ['ゑ\u309A', 'ゑ\u309A'],
    ['を\u3099', 'を\u3099'],
    ['を\u309A', 'を\u309A'],
    ['ん\u3099', 'ん\u3099'],
    ['ん\u309A', 'ん\u309A'],
    ['ナ\u3099', 'ナ\u3099'],
    ['ナ\u309A', 'ナ\u309A'],
    ['ニ\u3099', 'ニ\u3099'],
    ['ニ\u309A', 'ニ\u309A'],
    ['ヌ\u3099', 'ヌ\u3099'],
    ['ヌ\u309A', 'ヌ\u309A'],
    ['ネ\u3099', 'ネ\u3099'],
    ['ネ\u309A', 'ネ\u309A'],
    ['ノ\u3099', 'ノ\u3099'],
    ['ノ\u309A', 'ノ\u309A'],
    ['マ\u3099', 'マ\u3099'],
    ['マ\u309A', 'マ\u309A'],
    ['ミ\u3099', 'ミ\u3099'],
    ['ミ\u309A', 'ミ\u309A'],
    ['ム\u3099', 'ム\u3099'],
    ['ム\u309A', 'ム\u309A'],
    ['メ\u3099', 'メ\u3099'],
    ['メ\u309A', 'メ\u309A'],
    ['モ\u3099', 'モ\u3099'],
    ['モ\u309A', 'モ\u309A'],
    ['ャ\u3099', 'ャ\u3099'],
    ['ャ\u309A', 'ャ\u309A'],
    ['ヤ\u3099', 'ヤ\u3099'],
    ['ヤ\u309A', 'ヤ\u309A'],
    ['ュ\u3099', 'ュ\u3099'],
    ['ュ\u309A', 'ュ\u309A'],
    ['ユ\u3099', 'ユ\u3099'],
    ['ユ\u309A', 'ユ\u309A'],
    ['ョ\u3099', 'ョ\u3099'],
    ['ョ\u309A', 'ョ\u309A'],
    ['ヨ\u3099', 'ヨ\u3099'],
    ['ヨ\u309A', 'ヨ\u309A'],
    ['ラ\u3099', 'ラ\u3099'],
    ['ラ\u309A', 'ラ\u309A'],
    ['リ\u3099', 'リ\u3099'],
    ['リ\u309A', 'リ\u309A'],
    ['ル\u3099', 'ル\u3099'],
    ['ル\u309A', 'ル\u309A'],
    ['レ\u3099', 'レ\u3099'],
    ['レ\u309A', 'レ\u309A'],
    ['ロ\u3099', 'ロ\u3099'],
    ['ロ\u309A', 'ロ\u309A'],
    ['ヮ\u3099', 'ヮ\u3099'],
    ['ヮ\u309A', 'ヮ\u309A'],
    ['ワ\u3099', 'ワ\u3099'],
    ['ワ\u309A', 'ワ\u309A'],
    ['ヰ\u3099', 'ヰ\u3099'],
    ['ヰ\u309A', 'ヰ\u309A'],
    ['ヱ\u3099', 'ヱ\u3099'],
    ['ヱ\u309A', 'ヱ\u309A'],
    ['ヲ\u3099', 'ヲ\u3099'],
    ['ヲ\u309A', 'ヲ\u309A'],
    ['ン\u3099', 'ン\u3099'],
    ['ン\u309A', 'ン\u309A'],
];

export const combiningMisc: [string, string][] = [
    ['', ''],
    ['\u3099ハ', '\u3099ハ'],
    ['\u309Aハ', '\u309Aハ'],
    ['さくらし\u3099また\u3099いこん', 'さくらじまだいこん'],
    ['いっほ\u309Aん', 'いっぽん'],
];
