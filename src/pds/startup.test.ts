import assert from 'node:assert/strict';
import test from 'node:test';
import type { PdsContext, StartupDecision } from './context.js';
import { runStartupFlow, type StartupAction, type StartupFlowDeps } from './startup.js';
import type { PdsResult } from './tool.js';

const context: PdsContext = { path: '/w/pds-context.json', slot: 2, sisPort: 8088 };

function result(isError: boolean, text = 'done'): PdsResult {
  const value: PdsResult = {
    content: [{ type: 'text', text }],
    details: {
      exitCode: isError ? 1 : 0,
      stdout: '',
      stderr: '',
      command: [],
      pdsHome: '/opt/pds',
      interop: isError ? null : { server: 'smalltalk-interop', sisPort: '8088', slot: 2 },
    },
  };
  if (isError) value.isError = true;
  return value;
}

function harness(options: { mode?: string; choice?: string; connectFails?: boolean } = {}) {
  const calls: string[] = [];
  const selects: { title: string; choices: string[] }[] = [];
  const notes: { message: string; level: string | undefined }[] = [];
  const deps: StartupFlowDeps = {
    mode: options.mode ?? 'tui',
    ui: {
      async select(title, choices) {
        selects.push({ title, choices });
        return options.choice;
      },
      notify(message, level) {
        notes.push({ message, level });
      },
    },
    async connect(slot: number, action: StartupAction) {
      calls.push(`connect ${slot} ${action}`);
      return result(options.connectFails === true, 'SIS port did not accept a connection.');
    },
    pointInteropAt(ctx) {
      calls.push(`point ${ctx.sisPort}`);
    },
  };
  return { calls, selects, notes, deps };
}

async function run(decision: StartupDecision, options?: Parameters<typeof harness>[0]) {
  const h = harness(options);
  await runStartupFlow(decision, h.deps);
  return h;
}

test('a running slot is connected without asking', async () => {
  const h = await run({ kind: 'running', context });
  assert.deepEqual(h.calls, ['connect 2 status']);
  assert.deepEqual(h.selects, []);
  assert.equal(h.notes.length, 1);
  assert.match(h.notes[0]!.message, /slot 2/);
});

test('a running slot is also connected outside the TUI, silently', async () => {
  const h = await run({ kind: 'running', context }, { mode: 'rpc' });
  assert.deepEqual(h.calls, ['connect 2 status']);
  assert.deepEqual(h.notes, []);
});

test('a failed connection still points interop at the slot port and warns', async () => {
  const h = await run({ kind: 'running', context }, { connectFails: true });
  assert.deepEqual(h.calls, ['connect 2 status', 'point 8088']);
  assert.equal(h.notes[0]!.level, 'warning');
});

test('a stopped slot asks up, gui, or no in the TUI', async () => {
  const h = await run({ kind: 'stopped', context, hasImage: true }, { choice: 'up' });
  assert.equal(h.selects.length, 1);
  assert.match(h.selects[0]!.title, /slot 2/);
  assert.deepEqual(h.selects[0]!.choices, ['up', 'gui', 'no']);
  assert.deepEqual(h.calls, ['connect 2 up']);
});

test('choosing gui starts the slot with the GUI', async () => {
  const h = await run({ kind: 'stopped', context, hasImage: true }, { choice: 'gui' });
  assert.deepEqual(h.calls, ['connect 2 gui']);
});

test('choosing no, or dismissing the dialog, only points interop at the slot port', async () => {
  for (const choice of ['no', undefined]) {
    const h = await run(
      { kind: 'stopped', context, hasImage: true },
      choice === undefined ? {} : { choice },
    );
    assert.deepEqual(h.calls, ['point 8088']);
  }
});

test('a stopped slot is not started outside the TUI', async () => {
  for (const mode of ['rpc', 'print', 'json']) {
    const h = await run({ kind: 'stopped', context, hasImage: true }, { mode, choice: 'up' });
    assert.deepEqual(h.selects, []);
    assert.deepEqual(h.notes, []);
    assert.deepEqual(h.calls, ['point 8088']);
  }
});

test('a slot without an image is not offered up', async () => {
  const h = await run({ kind: 'stopped', context, hasImage: false }, { choice: 'up' });
  assert.deepEqual(h.selects, []);
  assert.deepEqual(h.calls, ['point 8088']);
  assert.match(h.notes[0]!.message, /reset/);
});

test('without pds, interop points at the file port and the TUI suggests /install-pds', async () => {
  const h = await run({ kind: 'no-pds', context });
  assert.deepEqual(h.calls, ['point 8088']);
  assert.match(h.notes[0]!.message, /\/install-pds/);
  const quiet = await run({ kind: 'no-pds', context }, { mode: 'rpc' });
  assert.deepEqual(quiet.calls, ['point 8088']);
  assert.deepEqual(quiet.notes, []);
});

test('an ignored context changes nothing and warns in the TUI', async () => {
  const h = await run({ kind: 'ignored', path: context.path, reason: 'ports differ' });
  assert.deepEqual(h.calls, []);
  assert.equal(h.notes[0]!.level, 'warning');
  assert.match(h.notes[0]!.message, /ports differ/);
  const quiet = await run({ kind: 'ignored', path: context.path, reason: 'x' }, { mode: 'rpc' });
  assert.deepEqual(quiet.notes, []);
});

test('the flow waits for an asynchronous pointInteropAt', async () => {
  const h = harness();
  let finished = false;
  h.deps.pointInteropAt = async () => {
    await new Promise((resolve) => setTimeout(resolve, 5));
    finished = true;
  };
  await runStartupFlow({ kind: 'no-pds', context }, h.deps);
  assert.equal(finished, true);
});
