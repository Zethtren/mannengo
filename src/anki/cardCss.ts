// Mocha values embedded here because Anki templates cannot import files.
// tests/anki/client.test.ts asserts these stay in sync with src/shared/theme.css.
export const CARD_CSS = `.card {
  font-family: "Hiragino Sans", "Noto Sans JP", sans-serif;
  font-size: 20px; text-align: center; line-height: 1.5;
  color: #cdd6f4; background: #1e1e2e;
}
hr#answer { border: 0; border-top: 1px solid #45475a; margin: 16px 0; }
.word { font-size: 40px; color: #cba6f7; }
.sentence { margin: 12px 0; }
.sentence b { color: #fab387; }
.reading { color: #a6adc8; }
.section { margin: 10px auto; max-width: 640px; text-align: left; background: #181825; border: 1px solid #313244; border-radius: 8px; padding: 8px 12px; }
.section ol { margin: 0; padding-left: 20px; }
.section i { color: #89b4fa; font-size: 0.8em; margin-right: 4px; }
.pitch { padding: 0 4px; border-radius: 4px; }
.pitch.heiban { color: #89b4fa; }
.pitch.atamadaka { color: #f38ba8; }
.pitch.nakadaka { color: #fab387; }
.pitch.odaka { color: #a6e3a1; }
.context { color: #a6adc8; font-size: 0.85em; }
.source, .source a { color: #6c7086; font-size: 0.75em; }
.ai { border-color: #cba6f7; }
.ok { color: #94e2d5; } .warn { color: #f9e2af; }
img { max-width: 100%; border-radius: 8px; border: 1px solid #11111b; }
`;
