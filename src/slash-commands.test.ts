import assert from 'node:assert/strict';
import test from 'node:test';
import {
  pdsCommandRequest,
  smalltalkCiCommandRequest,
  splitCommandLine,
  type Problem,
} from './slash-commands.js';

function problemOf(value: object): string {
  assert.ok('problem' in value, `expected a problem, got ${JSON.stringify(value)}`);
  return (value as Problem).problem;
}

test('splitCommandLine splits on whitespace', () => {
  assert.deepEqual(splitCommandLine('  slot   1\tup '), { tokens: ['slot', '1', 'up'] });
});

test('splitCommandLine keeps quoted text together', () => {
  assert.deepEqual(
    splitCommandLine(`-s Pharo64-14 "/tmp/my project/.smalltalk.ston" 'a b'`),
    { tokens: ['-s', 'Pharo64-14', '/tmp/my project/.smalltalk.ston', 'a b'] },
  );
});

test('splitCommandLine honors backslash escapes outside single quotes', () => {
  assert.deepEqual(splitCommandLine(String.raw`a\ b "c\"d" 'e\f'`), { tokens: ['a b', 'c"d', String.raw`e\f`] });
});

test('splitCommandLine keeps an empty quoted token', () => {
  assert.deepEqual(splitCommandLine(`a "" b`), { tokens: ['a', '', 'b'] });
});

test('splitCommandLine reports an unterminated quote', () => {
  assert.deepEqual(splitCommandLine('slot "1 up'), { problem: 'The command line has an unterminated " quote.' });
});

test('pdsCommandRequest passes tokens through as args', () => {
  assert.deepEqual(pdsCommandRequest('list-slots'), { args: ['list-slots'], connectSlot: undefined });
});

test('pdsCommandRequest takes --connect-slot out of args', () => {
  assert.deepEqual(pdsCommandRequest('slot 2 up --connect-slot 2'), { args: ['slot', '2', 'up'], connectSlot: 2 });
  assert.deepEqual(pdsCommandRequest('--connect-slot 3 slot 3 up'), { args: ['slot', '3', 'up'], connectSlot: 3 });
});

test('pdsCommandRequest rejects a bad --connect-slot', () => {
  for (const text of ['slot 1 up --connect-slot', 'slot 1 up --connect-slot one', 'slot 1 up --connect-slot 1 --connect-slot 2']) {
    assert.match(problemOf(pdsCommandRequest(text)), /--connect-slot/);
  }
});

test('empty commands report their usage', () => {
  assert.match(problemOf(pdsCommandRequest('   ')), /^Usage: \/pds/);
  assert.match(problemOf(smalltalkCiCommandRequest('')), /^Usage: \/smalltalkci/);
});

test('smalltalkCiCommandRequest passes tokens through as args', () => {
  assert.deepEqual(
    smalltalkCiCommandRequest('-s Pharo64-14 /abs/.smalltalk.ston'),
    { args: ['-s', 'Pharo64-14', '/abs/.smalltalk.ston'] },
  );
});

test('a quoting problem is reported by both commands', () => {
  assert.match(problemOf(pdsCommandRequest(`slot 'x`)), /unterminated ' quote/);
  assert.match(problemOf(smalltalkCiCommandRequest(`-s "x`)), /unterminated " quote/);
});
