import assert from 'node:assert/strict';
import test from 'node:test';
import type { Problem } from '../slash-commands.js';
import { pdsCommandRequest, pdsCommandRequestWithDefault } from './command.js';

function problemOf(value: object): string {
  assert.ok('problem' in value, `expected a problem, got ${JSON.stringify(value)}`);
  return (value as Problem).problem;
}

test('pdsCommandRequest passes tokens through as args', () => {
  assert.deepEqual(pdsCommandRequest('list-slots'), {
    args: ['list-slots'],
    connectSlot: undefined,
  });
});

test('pdsCommandRequest takes --connect-slot out of args', () => {
  assert.deepEqual(pdsCommandRequest('slot 2 up --connect-slot 2'), {
    args: ['slot', '2', 'up'],
    connectSlot: 2,
  });
  assert.deepEqual(pdsCommandRequest('--connect-slot 3 slot 3 up'), {
    args: ['slot', '3', 'up'],
    connectSlot: 3,
  });
});

test('pdsCommandRequest rejects a bad --connect-slot', () => {
  for (const text of [
    'slot 1 up --connect-slot',
    'slot 1 up --connect-slot one',
    'slot 1 up --connect-slot 1 --connect-slot 2',
  ]) {
    assert.match(problemOf(pdsCommandRequest(text)), /--connect-slot/);
  }
});

test('an empty /pds reports its usage', () => {
  assert.match(problemOf(pdsCommandRequest('   ')), /^Usage: \/pds/);
});

test('a quoting problem is reported', () => {
  assert.match(problemOf(pdsCommandRequest(`slot 'x`)), /unterminated ' quote/);
});

test('pdsCommandRequestWithDefault expands shorthands only with a default slot', () => {
  assert.deepEqual(pdsCommandRequestWithDefault('up', 2), {
    args: ['slot', '2', 'up'],
    connectSlot: 2,
  });
  assert.deepEqual(pdsCommandRequestWithDefault('up', undefined), {
    args: ['up'],
    connectSlot: undefined,
  });
  assert.deepEqual(pdsCommandRequestWithDefault('slot 1 up --connect-slot 1', 2), {
    args: ['slot', '1', 'up'],
    connectSlot: 1,
  });
  assert.match(problemOf(pdsCommandRequestWithDefault('  ', 2)), /^Usage: \/pds/);
  assert.match(problemOf(pdsCommandRequestWithDefault('up --connect-slot 4', 2)), /slot 2/);
});
