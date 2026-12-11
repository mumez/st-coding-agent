import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { acpEnvironment, resolvePiAcpEntry, stCommandPath, stCommandProblem } from './acp-env.js';

describe('stCommandPath', () => {
  it('points at the built st CLI inside the package', () => {
    assert.equal(stCommandPath('/pkg'), '/pkg/dist/cli.js');
  });
});

describe('acpEnvironment', () => {
  it('forces PI_ACP_PI_COMMAND to st and keeps everything else', () => {
    const env = acpEnvironment({ HOME: '/h', PI_ACP_PI_COMMAND: 'pi' }, '/pkg/dist/cli.js');
    assert.deepEqual(env, { HOME: '/h', PI_ACP_PI_COMMAND: '/pkg/dist/cli.js' });
  });
});

describe('stCommandProblem', () => {
  it('is null when st is executable', () => {
    assert.equal(
      stCommandProblem('/pkg/dist/cli.js', () => true),
      null,
    );
  });

  it('explains how to fix a missing or non-executable st', () => {
    assert.match(
      stCommandProblem('/pkg/dist/cli.js', () => false)!,
      /\/pkg\/dist\/cli\.js.*npm run build/,
    );
  });
});

describe('resolvePiAcpEntry', () => {
  it('reads the pi-acp bin from its package.json', () => {
    const entry = resolvePiAcpEntry({
      resolvePackageJson: () => '/nm/pi-acp/package.json',
      readJson: () => ({ bin: { 'pi-acp': 'dist/index.js' } }),
    });
    assert.equal(entry, '/nm/pi-acp/dist/index.js');
  });

  it('accepts a string bin', () => {
    const entry = resolvePiAcpEntry({
      resolvePackageJson: () => '/nm/pi-acp/package.json',
      readJson: () => ({ bin: 'cli.js' }),
    });
    assert.equal(entry, '/nm/pi-acp/cli.js');
  });

  it('fails clearly when pi-acp has no bin', () => {
    assert.throws(
      () =>
        resolvePiAcpEntry({
          resolvePackageJson: () => '/nm/pi-acp/package.json',
          readJson: () => ({}),
        }),
      /pi-acp.*bin/,
    );
  });
});
