import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { pathToFileURL } from 'node:url';
import type { ToolHomeSpec } from './homes.js';
import { runCommand } from './run-command.js';
import {
  FETCH_TIMEOUT_MS,
  nodeUpdateFs,
  type UpdateDeps,
  updateTool,
  updateToolRequest,
} from './update-tools.js';

const spec: ToolHomeSpec = {
  label: 'pharo-dev-spaces',
  envVar: 'PDS_HOME',
  dirName: 'pharo-dev-spaces',
  marker: 'pyproject.toml',
  repoUrl: 'https://github.com/mumez/pharo-dev-spaces.git',
  installCommand: 'install-pds',
  updateCommand: 'update-pds',
};

function git(cwd: string, args: string[]): string {
  return execFileSync(
    'git',
    [
      '-c',
      'user.name=st',
      '-c',
      'user.email=st@example.test',
      '-c',
      'commit.gpgsign=false',
      ...args,
    ],
    { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
  );
}

function writeMarker(dir: string, text = 'name = "pds"\n'): void {
  writeFileSync(join(dir, spec.marker), text);
}

/** Bare origin plus a seed clone that can publish new commits. */
function originRepo(): { remote: string; seed: string; fileUrl: string } {
  const root = mkdtempSync(join(tmpdir(), 'st-update-origin-'));
  const remote = join(root, 'remote.git');
  const seed = join(root, 'seed');
  mkdirSync(remote);
  git(remote, ['init', '--bare', '-b', 'main']);
  git(root, ['clone', remote, seed]);
  writeMarker(seed);
  git(seed, ['add', spec.marker]);
  git(seed, ['commit', '-m', 'initial']);
  git(seed, ['push', 'origin', 'main']);
  return { remote, seed, fileUrl: pathToFileURL(remote).href };
}

function publish(seed: string, text: string): void {
  writeMarker(seed, text);
  git(seed, ['add', spec.marker]);
  git(seed, ['commit', '-m', 'next']);
  git(seed, ['push', 'origin', 'main']);
}

function setup(
  options: {
    clone?: boolean;
    shallow?: boolean;
    env?: Record<string, string>;
    markerOnly?: boolean;
  } = {},
) {
  const userHome = mkdtempSync(join(tmpdir(), 'st-update-'));
  const target = join(userHome, '.st', spec.dirName);
  const origin = originRepo();
  mkdirSync(join(userHome, '.st'), { recursive: true });
  if (options.markerOnly) {
    mkdirSync(target, { recursive: true });
    writeMarker(target);
  } else if (options.clone !== false) {
    const cloneArgs =
      options.shallow === false
        ? ['clone', origin.remote, target]
        : ['clone', '--depth', '1', origin.fileUrl, target];
    git(userHome, cloneArgs);
  }
  const deps: UpdateDeps = {
    spec,
    userHome,
    env: options.env ?? {},
    fs: nodeUpdateFs,
    run: runCommand,
  };
  return { userHome, target, origin, deps };
}

function head(dir: string): string {
  return git(dir, ['rev-parse', 'HEAD']).trim();
}

describe('updateToolRequest', () => {
  it('accepts an empty line', () => {
    assert.deepEqual(updateToolRequest('  ', spec), {});
  });

  it('rejects extra arguments', () => {
    const result = updateToolRequest('--force', spec);
    assert.ok('problem' in result);
    assert.match(result.problem, /Unexpected arguments: --force/);
    assert.match(result.problem, /Usage: \/update-pds/);
  });
});

describe('updateTool', () => {
  it('tells the user to install when ~/.st has no checkout', async () => {
    const { target, deps } = setup({ clone: false });
    const result = await updateTool(deps);
    assert.equal(result.ok, false);
    assert.equal(result.home, null);
    assert.match(result.message, /not installed/);
    assert.match(result.message, /\/install-pds/);
    assert.match(result.message, new RegExp(target));
  });

  it('refuses a marker directory that is not a git repository', async () => {
    const { target, deps } = setup({ clone: false, markerOnly: true });
    const result = await updateTool(deps);
    assert.equal(result.ok, false);
    assert.equal(result.home, target);
    assert.match(result.message, /not a git repository/);
  });

  it('refuses a marker directory that only sits inside an enclosing git repository', async () => {
    const { userHome, target, deps } = setup({ clone: false, markerOnly: true });
    git(userHome, ['init', '-b', 'main']);
    writeFileSync(join(userHome, 'README'), 'dotfiles\n');
    git(userHome, ['add', 'README']);
    git(userHome, ['commit', '-m', 'dotfiles']);
    const outer = head(userHome);
    const result = await updateTool(deps);
    assert.equal(result.ok, false);
    assert.equal(result.home, target);
    assert.equal(result.updated, false);
    assert.equal(head(userHome), outer);
    assert.match(result.message, /not a git repository/);
  });

  it('reports that a shallow checkout is already up to date', async () => {
    const { target, deps } = setup();
    const before = head(target);
    const result = await updateTool(deps);
    assert.equal(result.ok, true);
    assert.equal(result.updated, false);
    assert.equal(head(target), before);
    assert.match(result.message, /already up to date/);
  });

  it('fast-forwards a shallow ~/.st checkout', async () => {
    const { target, origin, deps } = setup();
    const before = head(target);
    publish(origin.seed, 'name = "pds-next"\n');
    publish(origin.seed, 'name = "pds-later"\n');
    const result = await updateTool(deps);
    assert.equal(result.ok, true, result.message);
    assert.equal(result.updated, true);
    assert.notEqual(head(target), before);
    assert.equal(head(target), head(origin.seed));
    assert.match(result.message, /Updated pharo-dev-spaces/);
    assert.equal(git(target, ['rev-parse', '--is-shallow-repository']).trim(), 'true');
  });

  it('fast-forwards a full clone without making it shallow', async () => {
    const { target, origin, deps } = setup({ shallow: false });
    publish(origin.seed, 'name = "pds-full"\n');
    const result = await updateTool(deps);
    assert.equal(result.ok, true);
    assert.equal(result.updated, true);
    assert.equal(git(target, ['rev-parse', '--is-shallow-repository']).trim(), 'false');
  });

  it('refuses a dirty working tree and changes nothing', async () => {
    const { target, origin, deps } = setup();
    const before = head(target);
    writeMarker(target, 'dirty\n');
    publish(origin.seed, 'name = "pds-dirty"\n');
    const result = await updateTool(deps);
    assert.equal(result.ok, false);
    assert.equal(head(target), before);
    assert.match(result.message, /local changes/);
    assert.match(result.message, /Nothing was changed/);
  });

  it('refuses untracked files', async () => {
    const { target, deps } = setup();
    writeFileSync(join(target, 'notes.txt'), 'keep\n');
    const result = await updateTool(deps);
    assert.equal(result.ok, false);
    assert.match(result.message, /local changes/);
  });

  it('refuses detached HEAD', async () => {
    const { target, deps } = setup({ shallow: false });
    git(target, ['checkout', '--detach']);
    const result = await updateTool(deps);
    assert.equal(result.ok, false);
    assert.match(result.message, /detached HEAD/);
  });

  it('refuses a checkout that cannot fast-forward', async () => {
    const { target, origin, deps } = setup({ shallow: false });
    writeMarker(target, 'local\n');
    git(target, ['add', spec.marker]);
    git(target, ['commit', '-m', 'local']);
    const local = head(target);
    publish(origin.seed, 'name = "remote"\n');
    const result = await updateTool(deps);
    assert.equal(result.ok, false);
    assert.equal(head(target), local);
    assert.match(result.message, /could not fast-forward/);
  });

  it('updates ~/.st even when the env home is a different checkout', async () => {
    const { userHome, origin, deps } = setup();
    const envCheckout = join(userHome, 'env-pds');
    git(userHome, ['clone', origin.remote, envCheckout]);
    deps.env = { PDS_HOME: envCheckout };
    const envBefore = head(envCheckout);
    publish(origin.seed, 'name = "shared"\n');
    const result = await updateTool(deps);
    assert.equal(result.ok, true, result.message);
    assert.equal(result.updated, true);
    assert.equal(head(envCheckout), envBefore);
    assert.match(result.message, /PDS_HOME=/);
    assert.match(result.message, /st uses that checkout/);
    assert.match(result.message, /updates .* only/);
  });

  it('reports updated when merge moved HEAD but the marker disappeared', async () => {
    const { target, origin, deps } = setup({ shallow: false });
    publish(origin.seed, 'name = "pds-gone"\n');
    const real = deps.run;
    deps.run = async (argv, options) => {
      const result = await real(argv, options);
      if (argv.includes('merge')) unlinkSync(join(target, spec.marker));
      return result;
    };
    const result = await updateTool(deps);
    assert.equal(result.ok, false);
    assert.equal(result.updated, true);
    assert.match(result.message, /no pyproject\.toml/);
  });

  it('uses a long timeout for fetch', async () => {
    const { deps } = setup();
    const timeouts: number[] = [];
    deps.run = async (argv, options) => {
      if (argv.includes('fetch')) timeouts.push(options.timeoutMs);
      return runCommand(argv, options);
    };
    await updateTool(deps);
    assert.deepEqual(timeouts, [FETCH_TIMEOUT_MS]);
  });
});
