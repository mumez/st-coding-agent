import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { buildPiArgv, resolvePiCliPath } from './resolve-pi.js';
import { PI_SUBCOMMANDS } from './welcome-argv.js';

describe('buildPiArgv', () => {
  it('loads the package with -e and forwards user args', () => {
    assert.deepEqual(buildPiArgv('/pkg', ['--help']), ['-e', '/pkg', '--help']);
  });

  it('loads the welcome extension after the package when given', () => {
    assert.deepEqual(buildPiArgv('/pkg', [], '/pkg/extensions/welcome.ts'), [
      '-e',
      '/pkg',
      '-e',
      '/pkg/extensions/welcome.ts',
    ]);
  });

  it('adds --print when --st-doctor is set without print flags', () => {
    assert.deepEqual(buildPiArgv('/pkg', ['--st-doctor']), [
      '-e',
      '/pkg',
      '--print',
      '--st-doctor',
    ]);
  });

  it('does not duplicate --print when already present', () => {
    assert.deepEqual(buildPiArgv('/pkg', ['--st-doctor', '--print']), [
      '-e',
      '/pkg',
      '--st-doctor',
      '--print',
    ]);
    assert.deepEqual(buildPiArgv('/pkg', ['-p', '--st-doctor']), [
      '-e',
      '/pkg',
      '-p',
      '--st-doctor',
    ]);
  });

  for (const subcommand of PI_SUBCOMMANDS) {
    it(`passes the ${subcommand} subcommand to Pi unchanged`, () => {
      const argv = [subcommand, 'npm:foo', '--st-doctor'];
      assert.deepEqual(buildPiArgv('/pkg', argv, '/pkg/extensions/welcome.ts'), argv);
    });
  }

  it('still loads the package when a subcommand name is not the first argument', () => {
    assert.deepEqual(buildPiArgv('/pkg', ['--model', 'x', 'list']), ['-e', '/pkg', '--model', 'x', 'list']);
    assert.deepEqual(buildPiArgv('/pkg', ['--', 'list']), ['-e', '/pkg', '--', 'list']);
  });
});

describe('resolvePiCliPath', () => {
  it('uses require.resolve when package.json is exported', () => {
    const cli = resolvePiCliPath({
      resolvePackageJson: () => '/node_modules/@earendil-works/pi-coding-agent/package.json',
      resolvePaths: () => [],
      existsSync: () => false,
    });
    assert.equal(
      cli,
      '/node_modules/@earendil-works/pi-coding-agent/dist/bundle/cli.js',
    );
  });

  it('falls back to resolve.paths when package.json is not exported', () => {
    const cli = resolvePiCliPath({
      resolvePackageJson: () => {
        const error = new Error('not exported') as Error & { code?: string };
        error.code = 'ERR_PACKAGE_PATH_NOT_EXPORTED';
        throw error;
      },
      resolvePaths: () => ['/a', '/b'],
      existsSync: (path) =>
        path === '/b/@earendil-works/pi-coding-agent/package.json',
    });
    assert.equal(
      cli,
      '/b/@earendil-works/pi-coding-agent/dist/bundle/cli.js',
    );
  });

  it('rethrows unexpected resolve errors', () => {
    assert.throws(
      () =>
        resolvePiCliPath({
          resolvePackageJson: () => {
            throw Object.assign(new Error('missing'), { code: 'MODULE_NOT_FOUND' });
          },
          resolvePaths: () => [],
          existsSync: () => false,
        }),
      { code: 'MODULE_NOT_FOUND' },
    );
  });

  it('throws when package.json is not exported and not found on disk', () => {
    assert.throws(
      () =>
        resolvePiCliPath({
          resolvePackageJson: () => {
            const error = new Error('not exported') as Error & { code?: string };
            error.code = 'ERR_PACKAGE_PATH_NOT_EXPORTED';
            throw error;
          },
          resolvePaths: () => ['/empty'],
          existsSync: () => false,
        }),
      /Cannot resolve @earendil-works\/pi-coding-agent\/package.json/,
    );
  });
});
