import { describe, it, expect } from 'vitest';
import { execSync } from 'node:child_process';
import { existsSync } from 'node:fs';

describe('build', () => {
  it('produces the extension bundle', () => {
    execSync('npm run build', { stdio: 'pipe' });
    for (const f of ['manifest.json', 'background.js', 'content.js', 'youtube-main-world.js', 'options/index.html', 'popup/index.html', 'theme.css', 'icons/icon-48.png']) {
      expect(existsSync(`extension/dist/${f}`), f).toBe(true);
    }
  });
});
