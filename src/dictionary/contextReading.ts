// Readings that depend on the neighbouring text: counters after numbers, and 何, 中, 後, 間, 君.

const DIGIT: Record<string, number> = { 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };
const NUMBER = /[0-9０-９一二三四五六七八九十百千万億数何]+$/;
const PLAIN: Record<string, string> = {
  時: 'じ', 名: 'めい', 年: 'ねん', 歳: 'さい', 才: 'さい', 回: 'かい', 枚: 'まい', 台: 'だい', 度: 'ど', 番: 'ばん', 円: 'えん', 秒: 'びょう',
  点: 'てん', 話: 'わ', 羽: 'わ', 号: 'ごう', 月: 'がつ', 冊: 'さつ', 頭: 'とう', 着: 'ちゃく', 位: 'い', 件: 'けん', 階: 'かい', 軒: 'けん',
};
/** [usual, after 三, after 一六八十]: いっぽん, にほん, さんぼん. */
const CHANGING: Record<string, [string, string, string]> = {
  本: ['ほん', 'ぼん', 'ぽん'], 匹: ['ひき', 'びき', 'ぴき'], 杯: ['はい', 'ばい', 'ぱい'], 分: ['ふん', 'ぷん', 'ぷん'],
};

function counter(kanji: string, before: string, after: string): string | undefined {
  const num = before.match(NUMBER)?.[0].normalize('NFKC');
  if (!num) return undefined;
  const value = Number(num); // NaN for kanji numerals
  if (kanji === '人') return value === 1 || value === 2 ? 'り' : 'にん';
  if (kanji === '日') {
    if (value === 1 && before.slice(0, -num.length).endsWith('月')) return 'たち';
    return (value >= 2 && value <= 10) || [14, 20, 24].includes(value) ? 'か' : 'にち';
  }
  if (kanji === '分' && /^の[0-9０-９一二三四五六七八九十]/.test(after)) return 'ぶん'; // 4分の1
  const last = num[num.length - 1];
  const digit = DIGIT[last] ?? (/[十百千万億]/.test(last) ? 0 : Number(last));
  if ((kanji === '階' || kanji === '軒') && digit === 3) return kanji === '階' ? 'がい' : 'げん';
  const c = CHANGING[kanji];
  if (c) return digit === 3 ? c[1] : [0, 1, 6, 8].includes(digit) || (kanji === '分' && digit === 4) ? c[2] : c[0];
  return PLAIN[kanji];
}

/** Reading of `surface` (one kanji, perhaps with kana after it) where the text around it decides; else undefined. */
export function contextReading(surface: string, before: string, after: string): string | undefined {
  const m = surface.match(/^([㐀-䶿一-鿿])([ぁ-ゖ]*)$/);
  if (!m) return undefined;
  const [, kanji, kana] = m;
  let r: string | undefined;
  if (kanji === '何') r = !kana && /^[だでとのなて本枚回個人歳才年月日階匹杯台度番冊名点円件着]/.test(after) ? 'なん' : undefined;
  else if (kanji === '中') r = /[㐀-䶿一-鿿々ァ-ヺー]$/.test(before) && !/[今家]$/.test(before) ? 'ちゅう' : undefined;
  else if (kanji === '後') r = /[㐀-䶿一-鿿々]$/.test(before) ? 'ご' : undefined;
  else if (kanji === '間') r = /[0-9０-９一二三四五六七八九十数][日年月週分秒]$/.test(before) ? 'かん' : undefined;
  else if (kanji === '君') r = /[㐀-䶿一-鿿々ァ-ヺー]$/.test(before) ? 'くん' : undefined;
  else r = counter(kanji, before, after);
  return r && r + kana;
}
