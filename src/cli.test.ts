import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

const distDir = dirname(fileURLToPath(import.meta.url));
const packageRoot = dirname(distDir);
const home = mkdtempSync(join(tmpdir(), 'st-cli-test-'));

function versionIn(packageDir: string): string {
  return (JSON.parse(readFileSync(join(packageDir, 'package.json'), 'utf8')) as { version: string }).version;
}

function runSt(...args: string[]) {
  return spawnSync(process.execPath, [join(distDir, 'cli.js'), ...args], {
    encoding: 'utf8',
    timeout: 30_000,
    input: '',
    cwd: home,
    env: {
      ...process.env,
      HOME: home,
      USERPROFILE: home,
      PI_CODING_AGENT_DIR: join(home, 'agent'),
      PI_OFFLINE: '1',
    },
  });
}

describe('st version flags', () => {
  after(() => rmSync(home, { recursive: true, force: true }));

  const st = versionIn(packageRoot);
  const pi = versionIn(join(packageRoot, 'node_modules/@earendil-works/pi-coding-agent'));

  for (const flag of ['--version', '-v']) {
    it(`${flag} prints the st and Pi versions`, () => {
      const result = runSt(flag);
      assert.equal(result.stdout, `${st} - based on pi ${pi}\n`);
      assert.equal(result.status, 0);
    });
  }

  it('--st-version prints only the st version', () => {
    const result = runSt('--st-version');
    assert.equal(result.stdout, `${st}\n`);
    assert.equal(result.status, 0);
  });
});
