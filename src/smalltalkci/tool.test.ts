import assert from 'node:assert/strict';
import test from 'node:test';
import type { RunOptions, RunResult } from '../run-command.js';
import {
  runSmalltalkCi,
  SMALLTALK_CI_TIMEOUT_MS,
  type RunSmalltalkCiInput,
  type SmalltalkCiResult,
} from './tool.js';

const home = '/opt/smalltalkCI';
const ston = '/repo/MyProject/.smalltalk.ston';
const other = '/repo/Other/.smalltalk.ston';

type DriverOverrides = Partial<Omit<RunSmalltalkCiInput, 'run'>> & {
  run?: (argv: string[], options: RunOptions) => RunResult;
};

function driver(overrides: DriverOverrides = {}) {
  const runs: { argv: string[]; options: RunOptions }[] = [];
  const input: RunSmalltalkCiInput = {
    args: 'args' in overrides ? overrides.args : ['-s', 'Pharo64-14', ston],
    env: overrides.env ?? { SMALLTALK_CI_HOME: home },
    defaultImage: overrides.defaultImage ?? 'Pharo64-14',
    discoveredStonPaths: overrides.discoveredStonPaths ?? [],
    homeExists: overrides.homeExists ?? ((path) => path === home),
    fileExists: overrides.fileExists ?? ((path) => path === ston || path === other),
    signal: overrides.signal,
    async run(argv, options) {
      runs.push({ argv, options });
      if (overrides.run) return overrides.run(argv, options);
      return { exitCode: 0, stdout: '', stderr: '' };
    },
  };
  return { runs, input };
}

function assertRejected(result: SmalltalkCiResult, runs: unknown[], pattern: RegExp) {
  assert.equal(result.isError, true);
  assert.deepEqual(runs, []);
  assert.deepEqual(result.details, {
    exitCode: null,
    stdout: '',
    stderr: '',
    command: [],
    smalltalkCiHome: null,
  });
  assert.match(result.content[0]!.text, pattern);
}

const bin = '/opt/smalltalkCI/bin/smalltalkci';

test('a project ston runs bash on bin/smalltalkci in SMALLTALK_CI_HOME', async () => {
  const signal = new AbortController().signal;
  const { runs, input } = driver({
    signal,
    run: () => ({ exitCode: 0, stdout: 'Executed 12 tests\n', stderr: '' }),
  });
  const result = await runSmalltalkCi(input);
  const command = ['bash', bin, '-s', 'Pharo64-14', ston];
  assert.equal(result.isError, undefined);
  assert.equal(SMALLTALK_CI_TIMEOUT_MS, 2700000);
  assert.deepEqual(runs, [{ argv: command, options: { cwd: home, timeoutMs: 2700000, signal } }]);
  assert.deepEqual(result.details, {
    exitCode: 0,
    stdout: 'Executed 12 tests\n',
    stderr: '',
    command,
    smalltalkCiHome: home,
  });
  assert.match(result.content[0]!.text, /Exit code 0/);
  assert.match(result.content[0]!.text, /cwd: \/opt\/smalltalkCI/);
  assert.match(result.content[0]!.text, /Executed 12 tests/);
});

test('--smalltalk works like -s', async () => {
  const { runs, input } = driver({ args: [ston, '--smalltalk', 'Pharo64-13'] });
  const result = await runSmalltalkCi(input);
  assert.equal(result.isError, undefined);
  assert.deepEqual(runs[0]!.argv, ['bash', bin, ston, '--smalltalk', 'Pharo64-13']);
});

test('explicit -s and path win over the default image and discovered ston', async () => {
  const { runs, input } = driver({
    args: ['-s', 'Pharo64-12', ston],
    defaultImage: 'Pharo64-14',
    discoveredStonPaths: [other],
  });
  await runSmalltalkCi(input);
  assert.deepEqual(runs[0]!.argv, ['bash', bin, '-s', 'Pharo64-12', ston]);
});

test('without -s the default image is prepended', async () => {
  const { runs, input } = driver({ args: [ston], defaultImage: 'Pharo64-13' });
  const result = await runSmalltalkCi(input);
  assert.equal(result.isError, undefined);
  assert.deepEqual(runs[0]!.argv, ['bash', bin, '-s', 'Pharo64-13', ston]);
});

test('without a path the single discovered ston is used', async () => {
  for (const args of [undefined, [], ['-s', 'Pharo64-12']]) {
    const { runs, input } = driver({ args, discoveredStonPaths: [ston] });
    const result = await runSmalltalkCi(input);
    assert.equal(result.isError, undefined, JSON.stringify(args));
    const expected = args && args.length > 0 ? [...args, ston] : ['-s', 'Pharo64-14', ston];
    assert.deepEqual(runs[0]!.argv, ['bash', bin, ...expected]);
  }
});

test('without a path and no discovered ston it does not run', async () => {
  const { runs, input } = driver({ args: [], discoveredStonPaths: [] });
  assertRejected(await runSmalltalkCi(input), runs, /No \.smalltalk\.ston was found/);
});

test('without a path and several discovered stons it lists them and does not run', async () => {
  const { runs, input } = driver({ args: [], discoveredStonPaths: [ston, other] });
  const result = await runSmalltalkCi(input);
  assertRejected(result, runs, /several/);
  assert.match(result.content[0]!.text, /MyProject\/\.smalltalk\.ston/);
  assert.match(result.content[0]!.text, /Other\/\.smalltalk\.ston/);
});

test('--headful does not run', async () => {
  const { runs, input } = driver({ args: ['--headful', '-s', 'Pharo64-14', ston] });
  assertRejected(await runSmalltalkCi(input), runs, /--headful/);
});

test('non-string or empty args do not run', async () => {
  for (const args of [['-s', ''], [1], 'x']) {
    const { runs, input } = driver({ args });
    assertRejected(await runSmalltalkCi(input), runs, /array of non-empty strings/);
  }
});

test('a relative ston path does not run', async () => {
  const { runs, input } = driver({
    args: ['-s', 'Pharo64-14', 'MyProject/.smalltalk.ston'],
    discoveredStonPaths: [ston],
    fileExists: () => true,
  });
  assertRejected(await runSmalltalkCi(input), runs, /must be absolute/);
});

test('two ston paths do not run', async () => {
  const { runs, input } = driver({ args: ['-s', 'Pharo64-14', ston, other] });
  assertRejected(await runSmalltalkCi(input), runs, /found 2/);
});

test('a missing ston file does not run', async () => {
  const { runs, input } = driver({ fileExists: () => false });
  assertRejected(await runSmalltalkCi(input), runs, /does not exist/);
});

test('missing SMALLTALK_CI_HOME does not run', async () => {
  const { runs, input } = driver({ env: {} });
  assertRejected(await runSmalltalkCi(input), runs, /missing or is not an absolute path/);
});

test('a relative SMALLTALK_CI_HOME does not run', async () => {
  const { runs, input } = driver({ env: { SMALLTALK_CI_HOME: 'smalltalkCI' } });
  assertRejected(await runSmalltalkCi(input), runs, /missing or is not an absolute path/);
});

test('SMALLTALK_CI_HOME without bin/smalltalkci does not run', async () => {
  const { runs, input } = driver({ homeExists: () => false });
  assertRejected(await runSmalltalkCi(input), runs, /has no bin\/smalltalkci/);
});

test('-s without an image name does not run', async () => {
  for (const args of [[ston, '-s'], ['-s', '--foo', ston]]) {
    const { runs, input } = driver({ args });
    assertRejected(await runSmalltalkCi(input), runs, /-s or --smalltalk/);
  }
});

test('a non-zero exit sets isError and keeps stdout', async () => {
  const { input } = driver({
    run: () => ({ exitCode: 1, stdout: '3 tests failed\n', stderr: 'boom' }),
  });
  const result = await runSmalltalkCi(input);
  assert.equal(result.isError, true);
  assert.equal(result.details.exitCode, 1);
  assert.equal(result.details.stdout, '3 tests failed\n');
  assert.equal(result.details.stderr, 'boom');
  assert.match(result.content[0]!.text, /Exit code 1/);
});

test('a killed run reports a null exit code as an error', async () => {
  const { input } = driver({ run: () => ({ exitCode: null, stdout: '', stderr: '' }) });
  const result = await runSmalltalkCi(input);
  assert.equal(result.isError, true);
  assert.equal(result.details.exitCode, null);
  assert.match(result.content[0]!.text, /Exit code null/);
});

test('stdout and stderr are truncated to 100000 characters', async () => {
  const long = 'x'.repeat(100001);
  const { input } = driver({ run: () => ({ exitCode: 0, stdout: long, stderr: long }) });
  const result = await runSmalltalkCi(input);
  const expected = `${'x'.repeat(100000)}\n[truncated]`;
  assert.equal(result.details.stdout, expected);
  assert.equal(result.details.stderr, expected);
});
