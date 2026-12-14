import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { formatVersion, readPackageVersion, requestedVersion } from './version.js';

describe('requestedVersion', () => {
  it('returns null when no version flag is given', () => {
    assert.equal(requestedVersion([]), null);
    assert.equal(requestedVersion(['--st-doctor']), null);
    assert.equal(requestedVersion(['what does --version do?']), null);
  });

  it('recognizes the flags anywhere in argv', () => {
    assert.equal(requestedVersion(['--version']), 'full');
    assert.equal(requestedVersion(['-v']), 'full');
    assert.equal(requestedVersion(['--st-version']), 'st');
    assert.equal(requestedVersion(['--model', 'x', '--version']), 'full');
    assert.equal(requestedVersion(['-p', '--st-version']), 'st');
  });

  it('prefers --st-version, then --version, over other flags in any order', () => {
    assert.equal(requestedVersion(['--version', '--st-version']), 'st');
    assert.equal(requestedVersion(['--st-version', '-v']), 'st');
    assert.equal(requestedVersion(['--help', '--st-doctor', '--st-version']), 'st');
    assert.equal(requestedVersion(['--help', '--st-doctor', '--version']), 'full');
  });

  it('leaves arguments after -- to Pi', () => {
    assert.equal(requestedVersion(['--', '--version']), null);
    assert.equal(requestedVersion(['--', '--st-version']), null);
    assert.equal(requestedVersion(['--version', '--', '--st-version']), 'full');
  });

  it('leaves option values to Pi', () => {
    assert.equal(requestedVersion(['--model', '--version']), null);
    assert.equal(requestedVersion(['--system-prompt', '--st-version']), null);
    assert.equal(requestedVersion(['--export', '-v']), null);
  });

  it('leaves Pi subcommands to Pi', () => {
    assert.equal(requestedVersion(['install', '--version']), null);
    assert.equal(requestedVersion(['mcp', '--st-version']), null);
    assert.equal(requestedVersion(['--model', 'install', '--version']), 'full');
  });
});

describe('formatVersion', () => {
  it('names the st version and the Pi version it is based on', () => {
    assert.equal(formatVersion('0.1.0', '1.7.0'), '0.1.0 - based on pi 1.7.0');
  });
});

describe('readPackageVersion', () => {
  it('reads the version field', () => {
    assert.equal(
      readPackageVersion('/pkg/package.json', () => '{"version":"1.2.3"}'),
      '1.2.3',
    );
  });

  it('falls back to ? when the file is unreadable, invalid, or has no version', () => {
    assert.equal(
      readPackageVersion('/pkg/package.json', () => {
        throw new Error('ENOENT');
      }),
      '?',
    );
    assert.equal(
      readPackageVersion('/pkg/package.json', () => 'not json'),
      '?',
    );
    assert.equal(
      readPackageVersion('/pkg/package.json', () => '{}'),
      '?',
    );
  });
});
