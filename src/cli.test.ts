import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

const distDir = dirname(fileURLToPath(import.meta.url));
const packageRoot = dirname(distDir);
const piRoot = join(packageRoot, 'node_modules/@earendil-works/pi-coding-agent');
const home = mkdtempSync(join(tmpdir(), 'st-cli-test-'));

function versionIn(packageDir: string): string {
  return (JSON.parse(readFileSync(join(packageDir, 'package.json'), 'utf8')) as { version: string })
    .version;
}

function runNode(script: string, args: string[]) {
  return spawnSync(process.execPath, [script, ...args], {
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

function runSt(...args: string[]) {
  return runNode(join(distDir, 'cli.js'), args);
}

/** Bare Pi with this package as an extension, as after `pi install`. MCP servers are not started. */
function runPi(...args: string[]) {
  return runNode(join(piRoot, 'dist/bundle/cli.js'), [
    '-e',
    packageRoot,
    '--no-mcp',
    '--no-session',
    ...args,
  ]);
}

after(() => rmSync(home, { recursive: true, force: true }));

describe('st version flags', () => {
  const st = versionIn(packageRoot);
  const pi = versionIn(piRoot);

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

  it('pi -p --st-version prints only the st version through the extension', () => {
    const result = runPi('-p', '--st-version');
    assert.equal(result.stdout, `${st}\n`, result.stderr);
    assert.equal(result.status, 0);
  });

  it('the extension lists --st-version in --help', () => {
    const result = runPi('--help');
    assert.match(result.stdout, /^\s*--st-version\s+Print the st version/m, result.stderr);
    assert.equal(result.status, 0);
  });
});

describe('st with Pi subcommands', () => {
  for (const args of [['list', '--help'], ['update', '--help'], ['list']]) {
    it(`st ${args.join(' ')} behaves like pi ${args.join(' ')}`, () => {
      const pi = runNode(join(piRoot, 'dist/bundle/cli.js'), args);
      const st = runSt(...args);
      assert.notEqual(pi.stdout, '');
      assert.equal(st.stdout, pi.stdout, st.stderr);
      assert.equal(pi.status, 0);
      assert.equal(st.status, 0);
    });
  }

  it('st update refuses to update Pi and explains what to run instead', () => {
    const result = runSt('update');
    assert.equal(result.status, 1);
    assert.equal(result.stdout, '');
    assert.match(result.stderr, /npm install -g @mumez\/st@latest/);
    assert.match(result.stderr, /st update --extensions/);
  });
});
