import assert from 'node:assert/strict';
import test from 'node:test';
import { splitCommandLine, tokensOrProblem } from './slash-commands.js';

test('splitCommandLine splits on whitespace', () => {
  assert.deepEqual(splitCommandLine('  slot   1\tup '), { tokens: ['slot', '1', 'up'] });
});

test('splitCommandLine keeps quoted text together', () => {
  assert.deepEqual(splitCommandLine(`-s Pharo64-14 "/tmp/my project/.smalltalk.ston" 'a b'`), {
    tokens: ['-s', 'Pharo64-14', '/tmp/my project/.smalltalk.ston', 'a b'],
  });
});

test('splitCommandLine honors backslash escapes outside single quotes', () => {
  assert.deepEqual(splitCommandLine(String.raw`a\ b "c\"d" 'e\f'`), {
    tokens: ['a b', 'c"d', String.raw`e\f`],
  });
});

test('splitCommandLine keeps an empty quoted token', () => {
  assert.deepEqual(splitCommandLine(`a "" b`), { tokens: ['a', '', 'b'] });
});

test('splitCommandLine reports an unterminated quote', () => {
  assert.deepEqual(splitCommandLine('slot "1 up'), {
    problem: 'The command line has an unterminated " quote.',
  });
});

test('tokensOrProblem turns an empty line into the usage problem', () => {
  assert.deepEqual(tokensOrProblem('  ', 'Usage: x'), { problem: 'Usage: x' });
  assert.deepEqual(tokensOrProblem('a b', 'Usage: x'), { tokens: ['a', 'b'] });
});
