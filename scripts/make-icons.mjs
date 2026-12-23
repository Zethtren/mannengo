// Renders assets/icon.svg to every icon the extension and the Mac app use. Only needed after changing the SVG.
// Needs rsvg-convert (brew install librsvg).
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const svg = readFileSync(join(root, 'assets/icon.svg'), 'utf8');
// Mac app icons keep a margin around the tile; the extension's icons fill the square.
const filled = svg.replace('viewBox="0 0 1024 1024"', 'viewBox="92 92 840 840"');
const render = (source, size, file) => execFileSync('rsvg-convert', ['-w', size, '-h', size, '-o', join(root, file)], { input: source });

for (const s of [48, 96, 128]) render(filled, s, `extension/icons/icon-${s}.png`);
for (const s of [16, 32, 128, 256, 512]) for (const x of [1, 2]) {
  render(svg, s * x, `app/Mannengo/Mannengo/Assets.xcassets/AppIcon.appiconset/mac-icon-${s}@${x}x.png`);
}
render(svg, 256, 'app/Mannengo/Mannengo/Resources/Icon.png');
