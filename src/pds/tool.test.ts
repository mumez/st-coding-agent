import assert from 'node:assert/strict';
import { type AddressInfo, createServer } from 'node:net';
import test from 'node:test';
import type { HomeResolution } from '../homes.js';
import type { RunOptions, RunResult } from '../run-command.js';
import {
  type InteropBinding,
  type PortOpenFn,
  portOpen,
  type RunPdsInput,
  runPds,
} from './tool.js';

const home = '/opt/pharo-dev-spaces';

type DriverOverrides = {
  args?: unknown;
  connectSlot?: number;
  home?: HomeResolution;
  signal?: AbortSignal;
  run?: (argv: string[], options: RunOptions) => RunResult | Promise<RunResult>;
};

function driver(overrides: DriverOverrides = {}) {
  const runs: { argv: string[]; options: RunOptions }[] = [];
  const registrations: InteropBinding[] = [];
  const input: RunPdsInput = {
    args: overrides.args ?? ['list-slots'],
    connectSlot: overrides.connectSlot,
    home: overrides.home ?? { home, source: 'env' },
    signal: overrides.signal,
    async run(argv, options) {
      runs.push({ argv, options });
      if (overrides.run) return overrides.run(argv, options);
      return { exitCode: 0, stdout: '', stderr: '' };
    },
    portOpen: async () => true,
    registerInterop(binding) {
      registrations.push(binding);
    },
  };
  return { runs, registrations, input };
}

test('list-slots runs uv against the resolved home and does not register interop', async () => {
  const signal = new AbortController().signal;
  const { runs, registrations, input } = driver({
    signal,
    run() {
      return { exitCode: 0, stdout: 'slots\n', stderr: '' };
    },
  });
  const result = await runPds(input);
  assert.equal(result.isError, undefined);
  assert.deepEqual(
    runs.map((call) => call.argv),
    [['uv', 'run', '--project', home, 'pds', 'list-slots']],
  );
  assert.equal(runs[0]!.options.timeoutMs, 120000);
  assert.equal(runs[0]!.options.signal, signal);
  assert.deepEqual(registrations, []);
  assert.equal(result.details.exitCode, 0);
  assert.equal(result.details.stdout, 'slots\n');
  assert.equal(result.details.pdsHome, home);
  assert.equal(result.details.interop, null);
  assert.deepEqual(result.details.command, runs[0]!.argv);
  assert.match(result.content[0]!.text, /Exit code 0/);
  assert.match(result.content[0]!.text, /list-slots/);
  assert.match(result.content[0]!.text, /connectSlot was not set/);
});

test('connectSlot runs up, then status, and registers the SIS port', async () => {
  const statusStdout = '{"slot":1,"running":true,"port":8087}\n';
  const opened: { port: number; options: Parameters<PortOpenFn>[1] }[] = [];
  const { runs, registrations, input } = driver({
    args: ['slot', '1', 'up'],
    connectSlot: 1,
    async run(argv) {
      if (argv.at(-1) === 'status') {
        return { exitCode: 0, stdout: statusStdout, stderr: 'status-err' };
      }
      return { exitCode: 0, stdout: 'up\n', stderr: 'up-err' };
    },
  });
  input.portOpen = async (port, options) => {
    opened.push({ port, options });
    return true;
  };
  const result = await runPds(input);
  assert.equal(result.isError, undefined);
  assert.deepEqual(
    runs.map((call) => call.argv),
    [
      ['uv', 'run', '--project', home, 'pds', 'slot', '1', 'up'],
      ['uv', 'run', '--project', home, 'pds', 'slot', '1', 'status'],
    ],
  );
  assert.equal(runs[0]!.options.timeoutMs, 120000);
  assert.equal(runs[1]!.options.timeoutMs, 120000);
  assert.deepEqual(opened, [{ port: 8087, options: { timeoutMs: 120000, signal: undefined } }]);
  assert.deepEqual(registrations, [
    {
      server: 'smalltalk-interop',
      sisPort: '8087',
      slot: 1,
    },
  ]);
  assert.deepEqual(result.details.interop, registrations[0]);
  assert.equal(result.details.exitCode, 0);
  assert.equal(result.details.stdout, statusStdout);
  assert.equal(result.details.stderr, 'status-err');
  assert.deepEqual(result.details.command, runs[1]!.argv);
  assert.match(result.content[0]!.text, /The first pds command exited 0/);
  assert.match(result.content[0]!.text, /SIS port 8087/);
  assert.doesNotMatch(result.content[0]!.text, /up-err/);
});

test('a closed SIS port does not register interop', async () => {
  const { registrations, input } = driver({
    args: ['slot', '1', 'up'],
    connectSlot: 1,
    run(argv) {
      if (argv.at(-1) === 'status') {
        return { exitCode: 0, stdout: '{"running":true,"port":8087}', stderr: '' };
      }
      return { exitCode: 0, stdout: 'up\n', stderr: '' };
    },
  });
  input.portOpen = async () => false;
  const result = await runPds(input);
  assert.equal(result.isError, true);
  assert.deepEqual(registrations, []);
  assert.equal(result.details.interop, null);
  assert.match(result.content[0]!.text, /SIS port 8087 did not accept a connection/);
});

test('a stopped slot does not register interop', async () => {
  const { runs, registrations, input } = driver({
    args: ['slot', '1', 'up'],
    connectSlot: 1,
    run(argv) {
      if (argv.at(-1) === 'status') {
        return { exitCode: 0, stdout: '{"running":false,"port":8087}', stderr: '' };
      }
      return { exitCode: 0, stdout: 'up\n', stderr: '' };
    },
  });
  const result = await runPds(input);
  assert.equal(result.isError, true);
  assert.equal(runs.length, 2);
  assert.deepEqual(registrations, []);
  assert.equal(result.details.interop, null);
  assert.equal(result.details.exitCode, 0);
  assert.match(result.content[0]!.text, /The first pds command already succeeded/);
  assert.match(result.content[0]!.text, /not running/);
});

test('a non-zero command does not run status or register interop', async () => {
  const { runs, registrations, input } = driver({
    args: ['slot', '1', 'up'],
    connectSlot: 1,
    run() {
      return { exitCode: 3, stdout: 'failed\n', stderr: 'boom' };
    },
  });
  const result = await runPds(input);
  assert.equal(result.isError, true);
  assert.equal(runs.length, 1);
  assert.equal(runs[0]!.argv.at(-1), 'up');
  assert.deepEqual(registrations, []);
  assert.equal(result.details.interop, null);
  assert.equal(result.details.exitCode, 3);
  assert.equal(result.details.stdout, 'failed\n');
  assert.match(result.content[0]!.text, /did not exit 0/);
});

test('claude and --force do not run', async () => {
  for (const args of [
    ['slot', '1', 'claude'],
    ['prepare-dev-base', '--force'],
    ['cursor-agent'],
    ['opencode'],
    ['agy'],
  ]) {
    const { runs, registrations, input } = driver({ args });
    input.run = () => {
      throw new Error('run was called');
    };
    input.registerInterop = () => {
      throw new Error('registerInterop was called');
    };
    const result = await runPds(input);
    assert.equal(runs.length, 0);
    assert.equal(registrations.length, 0);
    assert.equal(result.isError, true);
    assert.equal(result.details.exitCode, null);
    assert.deepEqual(result.details.command, []);
    assert.equal(result.details.interop, null);
    assert.match(result.content[0]!.text, /Refused argument/);
  }
});

test('an unresolved home does not run and reports the problem', async () => {
  const { input } = driver({
    home: { problem: 'pharo-dev-spaces was not found. Run /install-pds.' },
  });
  input.run = () => {
    throw new Error('run was called');
  };
  input.registerInterop = () => {
    throw new Error('registerInterop was called');
  };
  const result = await runPds(input);
  assert.equal(result.isError, true);
  assert.equal(result.details.exitCode, null);
  assert.deepEqual(result.details.command, []);
  assert.equal(result.details.pdsHome, null);
  assert.equal(result.details.interop, null);
  assert.match(result.content[0]!.text, /Run \/install-pds/);
});

test('connectSlot 6 does not run', async () => {
  const { input } = driver({ args: ['list-slots'], connectSlot: 6 });
  input.run = () => {
    throw new Error('run was called');
  };
  input.registerInterop = () => {
    throw new Error('registerInterop was called');
  };
  const result = await runPds(input);
  assert.equal(result.isError, true);
  assert.equal(result.details.exitCode, null);
  assert.deepEqual(result.details.command, []);
  assert.equal(result.details.interop, null);
  assert.match(result.content[0]!.text, /connectSlot must be an integer from 1 through 5/);
});

test('long commands use the 30 minute timeout', async () => {
  for (const args of [
    ['setup-plain'],
    ['prepare-dev-base'],
    ['build-snapshot'],
    ['slot', '2', 'reset'],
  ]) {
    const { runs, input } = driver({ args });
    await runPds(input);
    assert.equal(runs[0]!.options.timeoutMs, 1800000);
  }
});

test('portOpen reports a listening port and a port that is not listening', async () => {
  const server = createServer();
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  try {
    assert.equal(await portOpen(port, { timeoutMs: 1000 }), true);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
  assert.equal(await portOpen(port, { timeoutMs: 500 }), false);
});

test('stdout and stderr truncate at 100000 characters', async () => {
  const { input } = driver({
    run() {
      return {
        exitCode: 0,
        stdout: 'a'.repeat(100001),
        stderr: 'b'.repeat(100000),
      };
    },
  });
  const result = await runPds(input);
  assert.equal(result.details.stdout, `${'a'.repeat(100000)}\n[truncated]`);
  assert.equal(result.details.stderr, 'b'.repeat(100000));
  assert.match(result.content[0]!.text, /\[truncated\]/);
});
