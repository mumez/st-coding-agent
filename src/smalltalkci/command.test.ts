import assert from 'node:assert/strict';
import test from 'node:test';
import type { Problem } from '../slash-commands.js';
import { smalltalkCiCommandRequest } from './command.js';

function problemOf(value: object): string {
  assert.ok('problem' in value, `expected a problem, got ${JSON.stringify(value)}`);
  return (value as Problem).problem;
}

test('an empty /smalltalkci is allowed so defaults apply', () => {
  assert.deepEqual(smalltalkCiCommandRequest('  '), { args: [] });
});

test('smalltalkCiCommandRequest passes tokens through as args', () => {
  assert.deepEqual(
    smalltalkCiCommandRequest('-s Pharo64-14 /abs/.smalltalk.ston'),
    { args: ['-s', 'Pharo64-14', '/abs/.smalltalk.ston'] },
  );
});

test('a quoting problem is reported', () => {
  assert.match(problemOf(smalltalkCiCommandRequest(`-s "x`)), /unterminated " quote/);
});
