import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { shouldLoadWelcome } from './welcome-argv.js';

const tty = { stdinIsTTY: true, stdoutIsTTY: true };

describe('shouldLoadWelcome', () => {
  it('loads for a plain interactive start, with or without an initial message', () => {
    assert.equal(shouldLoadWelcome([], tty), true);
    assert.equal(shouldLoadWelcome(['-c'], tty), true);
    assert.equal(shouldLoadWelcome(['--model', 'sonnet', 'fix the tests'], tty), true);
    assert.equal(shouldLoadWelcome(['--mode', 'text'], tty), true);
  });

  it('skips rpc/json modes, print, doctor, and informational flags', () => {
    for (const argv of [
      ['--mode', 'rpc'],
      ['--mode=json'],
      ['--mode', 'json'],
      ['-p', 'hi'],
      ['--print'],
      ['--st-doctor'],
      ['--help'],
      ['-h'],
      ['--version'],
      ['-v'],
      ['--st-version'],
      ['--export', 'a.jsonl'],
      ['--list-models'],
    ]) {
      assert.equal(shouldLoadWelcome(argv, tty), false, argv.join(' '));
    }
  });

  it('skips pi subcommands but not a message that happens to follow an option value', () => {
    assert.equal(shouldLoadWelcome(['install', 'npm:foo'], tty), false);
    assert.equal(shouldLoadWelcome(['auth', 'login'], tty), false);
    assert.equal(shouldLoadWelcome(['--model', 'update'], tty), true);
  });

  it('treats arguments after -- as messages', () => {
    assert.equal(shouldLoadWelcome(['--', '--help'], tty), true);
  });

  it('skips when stdin or stdout is not a terminal', () => {
    assert.equal(shouldLoadWelcome([], { stdinIsTTY: false, stdoutIsTTY: true }), false);
    assert.equal(shouldLoadWelcome([], { stdinIsTTY: true, stdoutIsTTY: false }), false);
  });
});
