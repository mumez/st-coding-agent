import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { resolveToolHome, type ToolHomeSpec } from './homes.js';
import { CLONE_TIMEOUT_MS, type InstallDeps, installTool, nodeInstallFs } from './install-tools.js';
import type { RunOptions } from './run-command.js';

const spec: ToolHomeSpec = {
  label: 'smalltalkCI',
  envVar: 'SMALLTALK_CI_HOME',
  dirName: 'smalltalkCI',
  marker: 'bin/smalltalkci',
  repoUrl: 'https://github.com/hpi-swa/smalltalkCI.git',
  installCommand: 'install-smalltalkci',
  updateCommand: 'update-smalltalkci',
};

/** Fake git: `git clone ... <target>` creates the marker unless told to fail. */
function setup(
  options: {
    cloneExit?: number;
    writeMarker?: boolean;
    confirm?: boolean | 'none';
    env?: Record<string, string>;
  } = {},
) {
  const userHome = mkdtempSync(join(tmpdir(), 'st-install-'));
  const target = join(userHome, '.st', 'smalltalkCI');
  const runs: { argv: string[]; options: RunOptions }[] = [];
  const confirms: string[] = [];
  const deps: InstallDeps = {
    spec,
    userHome,
    env: options.env ?? {},
    fs: nodeInstallFs,
    now: () => new Date(2026, 11, 4, 9, 8, 7),
    async run(argv, runOptions) {
      runs.push({ argv, options: runOptions });
      if (options.cloneExit)
        return { exitCode: options.cloneExit, stdout: '', stderr: 'fatal: nope' };
      const dest = argv.at(-1)!;
      mkdirSync(join(dest, 'bin'), { recursive: true });
      if (options.writeMarker !== false) writeFileSync(join(dest, 'bin', 'smalltalkci'), '');
      return { exitCode: 0, stdout: '', stderr: '' };
    },
  };
  if (options.confirm !== 'none') {
    deps.confirm = async (_title, message) => {
      confirms.push(message);
      return options.confirm === true;
    };
  }
  return { userHome, target, runs, confirms, deps };
}

describe('installTool', () => {
  it('clones into ~/.st when the home is missing', async () => {
    const { target, runs, deps } = setup();
    const result = await installTool(deps);
    assert.equal(result.ok, true);
    assert.equal(result.home, target);
    assert.deepEqual(
      runs.map((r) => r.argv),
      [['git', 'clone', '--depth', '1', spec.repoUrl, target]],
    );
    assert.equal(runs[0]!.options.timeoutMs, CLONE_TIMEOUT_MS);
    assert.ok(existsSync(join(target, 'bin', 'smalltalkci')));
    assert.match(result.message, /Installed smalltalkCI into/);
  });

  it('does nothing when the home is already installed', async () => {
    const { target, runs, deps } = setup();
    mkdirSync(join(target, 'bin'), { recursive: true });
    writeFileSync(join(target, 'bin', 'smalltalkci'), '');
    const result = await installTool(deps);
    assert.equal(result.ok, true);
    assert.equal(runs.length, 0);
    assert.match(result.message, /already installed/);
    assert.match(result.message, /\/update-smalltalkci/);
  });

  it('clones into an existing empty directory without asking', async () => {
    const { target, runs, confirms, deps } = setup();
    mkdirSync(target, { recursive: true });
    const result = await installTool(deps);
    assert.equal(result.ok, true);
    assert.equal(confirms.length, 0);
    assert.equal(runs.length, 1);
  });

  it('refuses to overwrite a non-empty directory without a UI to confirm', async () => {
    const { target, runs, deps } = setup({ confirm: 'none' });
    mkdirSync(target, { recursive: true });
    writeFileSync(join(target, 'keep.txt'), 'x');
    const result = await installTool(deps);
    assert.equal(result.ok, false);
    assert.equal(runs.length, 0);
    assert.ok(existsSync(join(target, 'keep.txt')));
    assert.match(result.message, /is not a smalltalkCI checkout/);
  });

  it('stops when the user declines the overwrite', async () => {
    const { target, runs, confirms, deps } = setup({ confirm: false });
    mkdirSync(target, { recursive: true });
    writeFileSync(join(target, 'keep.txt'), 'x');
    const result = await installTool(deps);
    assert.equal(result.ok, false);
    assert.equal(confirms.length, 1);
    assert.equal(runs.length, 0);
    assert.ok(existsSync(join(target, 'keep.txt')));
    assert.match(result.message, /Cancelled/);
  });

  it('moves the old directory aside when the user confirms, then clones', async () => {
    const { userHome, target, runs, deps } = setup({ confirm: true });
    mkdirSync(target, { recursive: true });
    writeFileSync(join(target, 'keep.txt'), 'x');
    const result = await installTool(deps);
    assert.equal(result.ok, true);
    assert.equal(runs.length, 1);
    const backup = `${target}.bak-20261204090807`;
    assert.ok(existsSync(join(backup, 'keep.txt')));
    assert.ok(readdirSync(join(userHome, '.st')).includes('smalltalkCI.bak-20261204090807'));
    assert.match(result.message, /moved to .*bak-20261204090807/);
  });

  it('reports a failed clone', async () => {
    const { deps } = setup({ cloneExit: 128 });
    const result = await installTool(deps);
    assert.equal(result.ok, false);
    assert.equal(result.home, null);
    assert.match(result.message, /git clone exited 128/);
    assert.match(result.message, /fatal: nope/);
  });

  it('reports a clone that lacks the marker', async () => {
    const { deps } = setup({ writeMarker: false });
    const result = await installTool(deps);
    assert.equal(result.ok, false);
    assert.match(result.message, /no bin\/smalltalkci/);
  });

  it('notes when the env override is set', async () => {
    const { deps } = setup({ env: { SMALLTALK_CI_HOME: '/opt/ci' } });
    const result = await installTool(deps);
    assert.equal(result.ok, true);
    assert.match(result.message, /SMALLTALK_CI_HOME=\/opt\/ci is set/);
  });

  it('makes home resolution succeed after the install', async () => {
    const { userHome, target, deps } = setup();
    assert.ok('problem' in resolveToolHome(spec, {}, userHome, existsSync));
    await installTool(deps);
    assert.deepEqual(resolveToolHome(spec, {}, userHome, existsSync), {
      home: target,
      source: 'default',
    });
  });
});
