import assert from 'node:assert/strict';
import test from 'node:test';
import type { HomeResolution } from '../homes.js';
import type { RunOptions, RunResult } from '../run-command.js';
import {
  decideStartupSlot,
  expandDefaultSlot,
  type PdsContext,
  type PdsContextState,
  parsePdsContext,
  pdsContextPromptParagraph,
  readPdsContext,
  type StartupDecision,
} from './context.js';

const context: PdsContext = {
  path: '/w/pds-context.json',
  slot: 2,
  sisPort: 8088,
  agent: 'claude',
  pdsRoot: '/home/me/pharo-dev-spaces',
};

function problemOf(value: object): string {
  assert.ok('problem' in value, `expected a problem, got ${JSON.stringify(value)}`);
  return (value as { problem: string }).problem;
}

test('parsePdsContext reads slot and sisPort', () => {
  const text = JSON.stringify({
    agent: 'claude',
    slot: 'slot2',
    pdsRoot: '/home/me/pharo-dev-spaces',
    sisPort: 8088,
    updatedAt: '2026-12-07T15:04:05+09:00',
  });
  assert.deepEqual(parsePdsContext('/w/pds-context.json', text), context);
});

test('parsePdsContext keeps optional fields optional', () => {
  assert.deepEqual(
    parsePdsContext('/w/pds-context.json', JSON.stringify({ slot: 'slot5', sisPort: 9000 })),
    { path: '/w/pds-context.json', slot: 5, sisPort: 9000 },
  );
});

test('parsePdsContext reports broken or invalid files', () => {
  for (const text of [
    '{not json',
    '[]',
    'null',
    JSON.stringify({ sisPort: 8088 }),
    JSON.stringify({ slot: 'slot2' }),
    JSON.stringify({ slot: 2, sisPort: 8088 }),
    JSON.stringify({ slot: 'slot0', sisPort: 8088 }),
    JSON.stringify({ slot: 'slot6', sisPort: 8088 }),
    JSON.stringify({ slot: 'slotx', sisPort: 8088 }),
    JSON.stringify({ slot: 'slot2', sisPort: '8088' }),
    JSON.stringify({ slot: 'slot2', sisPort: 0 }),
    JSON.stringify({ slot: 'slot2', sisPort: 70000 }),
    JSON.stringify({ slot: 'slot2', sisPort: 80.5 }),
  ]) {
    assert.match(problemOf(parsePdsContext('/w/pds-context.json', text)), /pds-context\.json/);
  }
});

test('expandDefaultSlot inserts the default slot before a slot action', () => {
  assert.deepEqual(expandDefaultSlot({ args: ['status'], connectSlot: undefined }, 2), {
    args: ['slot', '2', 'status'],
    connectSlot: undefined,
  });
  assert.deepEqual(
    expandDefaultSlot({ args: ['reset', '--ref', 'A:b'], connectSlot: undefined }, 2),
    { args: ['slot', '2', 'reset', '--ref', 'A:b'], connectSlot: undefined },
  );
  assert.deepEqual(expandDefaultSlot({ args: ['down'], connectSlot: undefined }, 2), {
    args: ['slot', '2', 'down'],
    connectSlot: undefined,
  });
});

test('expandDefaultSlot connects after a shorthand up or gui', () => {
  assert.deepEqual(expandDefaultSlot({ args: ['up'], connectSlot: undefined }, 3), {
    args: ['slot', '3', 'up'],
    connectSlot: 3,
  });
  assert.deepEqual(
    expandDefaultSlot({ args: ['gui', '--agentic-browser'], connectSlot: undefined }, 3),
    { args: ['slot', '3', 'gui', '--agentic-browser'], connectSlot: 3 },
  );
});

test('expandDefaultSlot accepts an explicit --connect-slot for the default slot', () => {
  assert.deepEqual(expandDefaultSlot({ args: ['up'], connectSlot: 3 }, 3), {
    args: ['slot', '3', 'up'],
    connectSlot: 3,
  });
  assert.deepEqual(expandDefaultSlot({ args: ['status'], connectSlot: 3 }, 3), {
    args: ['slot', '3', 'status'],
    connectSlot: 3,
  });
});

test('expandDefaultSlot rejects a shorthand whose --connect-slot names another slot', () => {
  const problem = problemOf(expandDefaultSlot({ args: ['up'], connectSlot: 4 }, 3));
  assert.match(problem, /slot 3/);
  assert.match(problem, /--connect-slot 4/);
  assert.match(problem, /\/pds slot 4 up --connect-slot 4/);
});

test('expandDefaultSlot leaves other commands and missing defaults alone', () => {
  for (const args of [['list-slots'], ['slot', '1', 'up'], ['config'], ['build-snapshot']]) {
    const request = { args, connectSlot: undefined };
    assert.deepEqual(expandDefaultSlot(request, 2), request);
  }
  const request = { args: ['up'], connectSlot: undefined };
  assert.deepEqual(expandDefaultSlot(request, undefined), request);
});

type StatusReply = RunResult | ((argv: string[]) => RunResult);

function decide(home: HomeResolution, reply: StatusReply) {
  const runs: { argv: string[]; options: RunOptions }[] = [];
  const decision = decideStartupSlot({
    context,
    home,
    async run(argv, options) {
      runs.push({ argv, options });
      return typeof reply === 'function' ? reply(argv) : reply;
    },
  });
  return { runs, decision };
}

const installed: HomeResolution = { home: '/opt/pds', source: 'env' };

function statusJson(fields: Record<string, unknown>): RunResult {
  return { exitCode: 0, stdout: JSON.stringify({ slot: 2, ...fields }), stderr: '' };
}

test('decideStartupSlot runs slot status with the resolved pds', async () => {
  const { runs, decision } = decide(
    installed,
    statusJson({ port: 8088, running: true, hasImage: true }),
  );
  assert.deepEqual(await decision, { kind: 'running', context });
  assert.deepEqual(
    runs.map((call) => call.argv),
    [['uv', 'run', '--project', '/opt/pds', 'pds', 'slot', '2', 'status']],
  );
});

test('decideStartupSlot reports a stopped slot and whether it has an image', async () => {
  assert.deepEqual(
    await decide(installed, statusJson({ port: 8088, running: false, hasImage: true })).decision,
    { kind: 'stopped', context, hasImage: true },
  );
  assert.deepEqual(
    await decide(installed, statusJson({ port: 8088, running: false, hasImage: false })).decision,
    { kind: 'stopped', context, hasImage: false },
  );
});

test('decideStartupSlot ignores the context when the status port differs', async () => {
  const decision = await decide(
    installed,
    statusJson({ port: 9000, running: true, hasImage: true }),
  ).decision;
  assert.equal(decision.kind, 'ignored');
  assert.match((decision as { reason: string }).reason, /8088/);
  assert.match((decision as { reason: string }).reason, /9000/);
});

test('decideStartupSlot ignores the context when slot status fails', async () => {
  for (const reply of [
    { exitCode: 1, stdout: '', stderr: 'boom' },
    { exitCode: 0, stdout: 'not json', stderr: '' },
    statusJson({ port: null, running: false, hasImage: true }),
  ]) {
    const decision: StartupDecision = await decide(installed, reply).decision;
    assert.equal(decision.kind, 'ignored', JSON.stringify(reply));
  }
});

test('decideStartupSlot falls back to the file when pds is not installed', async () => {
  const { runs, decision } = decide(
    { problem: 'pharo-dev-spaces was not found.' },
    statusJson({ port: 8088, running: true, hasImage: true }),
  );
  assert.deepEqual(await decision, { kind: 'no-pds', context });
  assert.deepEqual(runs, []);
});

const settled = (decision: StartupDecision): PdsContextState => ({ phase: 'settled', decision });

test('pdsContextPromptParagraph says the slot is still being checked', () => {
  const text = pdsContextPromptParagraph({ phase: 'checking', context }, undefined);
  assert.match(text, /slot 2/);
  assert.match(text, /8088/);
  assert.match(text, /still checking/);
  assert.match(text, /\["slot", "2", "status"\]/);
});

test('pdsContextPromptParagraph says st is connecting to a running slot', () => {
  const text = pdsContextPromptParagraph(
    { phase: 'acting', decision: { kind: 'running', context } },
    undefined,
  );
  assert.match(text, /default pds slot is 2/);
  assert.match(text, /connecting/);
  assert.doesNotMatch(text, /points at/);
});

test('pdsContextPromptParagraph says st is asking about a stopped slot', () => {
  const text = pdsContextPromptParagraph(
    { phase: 'acting', decision: { kind: 'stopped', context, hasImage: true } },
    undefined,
  );
  assert.match(text, /not running/);
  assert.match(text, /asking the user/);
});

test('pdsContextPromptParagraph describes a settled default slot', () => {
  const running = pdsContextPromptParagraph(settled({ kind: 'running', context }), 2);
  assert.match(running, /default pds slot is 2/);
  assert.match(running, /8088/);
  assert.match(running, /connected/);

  const unreachable = pdsContextPromptParagraph(settled({ kind: 'running', context }), undefined);
  assert.match(unreachable, /points at SIS port 8088/);

  const stopped = pdsContextPromptParagraph(
    settled({ kind: 'stopped', context, hasImage: true }),
    undefined,
  );
  assert.match(stopped, /default pds slot is 2/);
  assert.match(stopped, /not running/);
  assert.match(stopped, /only if the user asks/);

  const started = pdsContextPromptParagraph(
    settled({ kind: 'stopped', context, hasImage: true }),
    2,
  );
  assert.match(started, /connected/);

  const noPds = pdsContextPromptParagraph(settled({ kind: 'no-pds', context }), undefined);
  assert.match(noPds, /install-pds/);
});

test('pdsContextPromptParagraph explains an ignored context in any phase', () => {
  for (const phase of ['acting', 'settled'] as const) {
    const text = pdsContextPromptParagraph(
      { phase, decision: { kind: 'ignored', path: context.path, reason: 'why' } },
      undefined,
    );
    assert.match(text, /ignored/);
    assert.match(text, /why/);
    assert.doesNotMatch(text, /default pds slot/);
  }
});

test('readPdsContext reports a file it cannot read', () => {
  const problem = readPdsContext('/w/pds-context.json', () => {
    throw new Error('EACCES: permission denied');
  });
  assert.match(problemOf(problem), /pds-context\.json/);
  assert.match(problemOf(problem), /EACCES/);
});

test('readPdsContext parses what it reads', () => {
  const read = readPdsContext('/w/pds-context.json', (path) => {
    assert.equal(path, '/w/pds-context.json');
    return JSON.stringify({ slot: 'slot2', sisPort: 8088 });
  });
  assert.deepEqual(read, { path: '/w/pds-context.json', slot: 2, sisPort: 8088 });
});
