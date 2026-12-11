import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { updatesPiItself } from './pi-update.js';

describe('updatesPiItself', () => {
  for (const args of [
    [],
    ['--force'],
    ['--approve'],
    ['-a'],
    ['--no-approve'],
    ['-na'],
    ['self'],
    ['pi'],
    ['--force', 'pi'],
    ['pi', '--extensions'],
    ['--self'],
    ['--all'],
    ['--self', '--extensions'],
    ['--all', '--models'],
    ['--extension', 'npm:foo', '--self'],
  ]) {
    it(`is true for ${['update', ...args].join(' ')}`, () => {
      assert.equal(updatesPiItself(['update', ...args]), true);
    });
  }

  for (const args of [
    ['--extensions'],
    ['--models'],
    ['--extension', 'npm:foo'],
    ['--extension', 'pi'],
    ['--extension'],
    ['npm:foo'],
    ['npm:foo', '--approve'],
    ['--help'],
    ['-h'],
    ['--self', '--help'],
    ['pi', '-h'],
    ['--bogus'],
    ['--version'],
    ['--force', '--bogus'],
    ['--catalog', 'https://example.com'],
    ['--models', 'pi'],
    ['-e', 'pi'],
  ]) {
    it(`is false for ${['update', ...args].join(' ')}`, () => {
      assert.equal(updatesPiItself(['update', ...args]), false);
    });
  }

  it('is false when update is not the subcommand', () => {
    assert.equal(updatesPiItself([]), false);
    assert.equal(updatesPiItself(['list']), false);
    assert.equal(updatesPiItself(['install', 'pi']), false);
    assert.equal(updatesPiItself(['--model', 'x', 'update']), false);
  });
});
