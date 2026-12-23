# Notice

Mannengo, copyright (C) 2026 Mannengo contributors, is free software under the **GNU General Public License, version 3 or later** (see `LICENSE`). It comes with no warranty.

**Name and logo.** As section 7(e) of that licence allows, no rights are granted to use the name "Mannengo" (万年語) or its fountain pen nib logo as the name or branding of another product. If you distribute a modified or paid version, give it a different name and logo. Saying that your work is based on Mannengo is fine.

## Code copied or adapted

| Source | Licence | Where |
|---|---|---|
| [Yomitan](https://github.com/yomidevs/yomitan) @ `93f66dd`, (C) 2023-2026 Yomitan Authors, (C) 2020-2022 Yomichan Authors | GPL-3.0-or-later | `src/dictionary/japaneseTransforms.ts` (tables copied); `src/dictionary/deinflect.ts`, `src/dictionary/emphasis.ts`, `src/content/furigana.ts`, `src/content/popup.ts`, `src/content/scanner.ts` (ported or adapted); `tests/fixtures/yomitan/` (test tables copied) |

Each of those files names the Yomitan files it came from. This is why Mannengo is under the GPL, and why no rule against commercial use can be added to it.

## Libraries bundled in the app

Full texts are in `THIRD_PARTY_LICENSES.txt`.

- [fflate](https://github.com/101arrowz/fflate), MIT
- [zod](https://github.com/colinhacks/zod), MIT
- [Catppuccin](https://github.com/catppuccin/palette) colours, MIT
- [webextension-polyfill](https://github.com/mozilla/webextension-polyfill), MPL-2.0, unmodified

## Data

None of the dictionaries are in this repository, apart from a few sample entries in `tests/` and JMdict's tag list in `src/content/jmdictTags.ts`. `npm run build:dict` downloads them and converts them to the app's own format.

- **JMdict and JMnedict** are the property of the [Electronic Dictionary Research and Development Group](https://www.edrdg.org/), used in conformance with the Group's [licence](https://www.edrdg.org/edrdg/licence.html) (CC BY-SA 4.0), via [jmdict-simplified](https://github.com/scriptin/jmdict-simplified) (CC BY-SA 4.0).
- **Pitch accents** come from [Kanjium](https://github.com/mifunetoshiro/kanjium), CC BY-SA 4.0. The pitch accent notation was provided by Uros O. through his free database.
- **Japanese definitions** come from [Japanese Wiktionary](https://ja.wiktionary.org/) and its contributors, CC BY-SA 4.0, extracted by [Wiktextract](https://kaikki.org/) (Tatu Ylonen, LREC 2022).
- **Word frequencies** come from [jpdb.io](https://jpdb.io/) via [Kuuuube/yomitan-dictionaries](https://github.com/Kuuuube/yomitan-dictionaries). **These have no stated licence, so do not redistribute a built app or dictionary that contains them.**

## Consulted, not copied

- [asbplayer](https://github.com/killergerbah/asbplayer), AGPL-3.0: how streaming sites expose subtitles and episode titles.
- [Tatoeba](https://tatoeba.org/), CC BY 2.0 FR: its human-reviewed furigana was used to measure accuracy.

Subtitles come from [Jimaku](https://jimaku.cc/) at the user's request and are not included. Mannengo is not affiliated with any project, streaming service or company named here.
