import { describe, it, expect } from 'vitest';
import { execSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

describe('build', () => {
  it('produces the extension bundle', () => {
    execSync('npm run build', { stdio: 'pipe' });
    for (const f of ['manifest.json', 'background.js', 'content.js', 'youtube-main-world.js', 'options/index.html', 'popup/index.html', 'theme.css', 'icons/icon-48.png']) {
      expect(existsSync(`extension/dist/${f}`), f).toBe(true);
    }
  });
  it('does not inject theme.css into host pages (the shadow root loads it), but keeps it web-accessible', () => {
    const m = JSON.parse(readFileSync('extension/manifest.json', 'utf8'));
    for (const cs of m.content_scripts) expect(cs.css ?? []).not.toContain('theme.css');
    expect(m.web_accessible_resources[0].resources).toContain('theme.css');
  });
  it('build-app.sh stops with a clear message when the dictionary is not built', () => {
    const dir = mkdtempSync(join(tmpdir(), 'km-build-app-'));
    mkdirSync(join(dir, 'scripts'));
    copyFileSync('scripts/build-app.sh', join(dir, 'scripts/build-app.sh'));
    let out = '';
    try { execSync(`bash "${join(dir, 'scripts/build-app.sh')}"`, { stdio: 'pipe' }); } catch (e) { out = String((e as { stderr: Buffer }).stderr); }
    expect(out).toContain('run npm run build:dict first');
  });
});
