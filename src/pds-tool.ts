import { connect } from 'node:net';
import { isAbsolute } from 'node:path';
import type { RunFn } from './run-command.js';

export const SHORT_TIMEOUT_MS = 120_000;
export const LONG_TIMEOUT_MS = 1_800_000;
export const OUTPUT_LIMIT = 100_000;
const TRUNCATION_MARKER = '\n[truncated]';
export const BLOCKED_ARGS: ReadonlySet<string> = new Set([
  'claude',
  'cursor-agent',
  'opencode',
  'agy',
  '--force',
]);
const LONG_COMMANDS: ReadonlySet<string> = new Set(['setup-plain', 'prepare-dev-base', 'build-snapshot']);
export const MIN_SLOT = 1;
export const MAX_SLOT = 5;
export const INTEROP_SERVER = 'smalltalk-interop';

export type InteropBinding = {
  server: typeof INTEROP_SERVER;
  sisPort: string;
  slot: number;
};

export type PdsDetails = {
  exitCode: number | null;
  stdout: string;
  stderr: string;
  command: string[];
  pdsHome: string | null;
  interop: InteropBinding | null;
};

export type PdsResult = {
  content: { type: 'text'; text: string }[];
  details: PdsDetails;
  isError?: true;
};

export type PortOpenFn = (
  port: number,
  options: { timeoutMs: number; signal?: AbortSignal },
) => Promise<boolean>;

export type RunPdsInput = {
  args: unknown;
  connectSlot?: number;
  env: { PDS_HOME?: string };
  homeExists: (path: string) => boolean;
  run: RunFn;
  portOpen: PortOpenFn;
  registerInterop: (binding: InteropBinding) => void;
  signal?: AbortSignal;
};

type FinishFields = {
  isError?: boolean;
  exitCode: number | null | undefined;
  firstExitCode?: number | null;
  stdout: string;
  stderr: string;
  command: string[];
  pdsHome: string | null;
  interop: InteropBinding | null;
  unboundReason?: string;
};

function timeoutFor(args: string[]): number {
  if (LONG_COMMANDS.has(args[0]!)) return LONG_TIMEOUT_MS;
  if (args[0] === 'slot' && args[2] === 'reset') return LONG_TIMEOUT_MS;
  return SHORT_TIMEOUT_MS;
}

export function pdsCommand(home: string, args: string[]): string[] {
  return ['uv', 'run', '--project', home, 'pds', ...args];
}

export function truncateOutput(text: unknown): string {
  const value = typeof text === 'string' ? text : '';
  if (value.length <= OUTPUT_LIMIT) return value;
  return `${value.slice(0, OUTPUT_LIMIT)}${TRUNCATION_MARKER}`;
}

function renderText(fields: FinishFields): string {
  const exitCode =
    fields.exitCode === null || fields.exitCode === undefined ? 'null' : String(fields.exitCode);
  const lines = [`Exit code ${exitCode}.`];
  if (fields.firstExitCode !== undefined) {
    lines.push(`The first pds command exited ${fields.firstExitCode}.`);
  }
  lines.push(`Command: ${JSON.stringify(fields.command)}`);
  lines.push('stdout:', fields.stdout, 'stderr:', fields.stderr);
  if (fields.interop) {
    lines.push(
      `${fields.interop.server} is bound to slot ${fields.interop.slot} on SIS port ${fields.interop.sisPort}.`,
    );
  } else if (fields.unboundReason) {
    lines.push(fields.unboundReason);
  }
  return lines.join('\n');
}

function finish(fields: FinishFields): PdsResult {
  const stdout = truncateOutput(fields.stdout);
  const stderr = truncateOutput(fields.stderr);
  const result: PdsResult = {
    content: [{ type: 'text', text: renderText({ ...fields, stdout, stderr }) }],
    details: {
      exitCode: fields.exitCode ?? null,
      stdout,
      stderr,
      command: fields.command,
      pdsHome: fields.pdsHome,
      interop: fields.interop,
    },
  };
  if (fields.isError) result.isError = true;
  return result;
}

function reject(unboundReason: string): PdsResult {
  return finish({
    isError: true,
    exitCode: null,
    stdout: '',
    stderr: '',
    command: [],
    pdsHome: null,
    interop: null,
    unboundReason,
  });
}

export function argsProblem(args: unknown): string | null {
  if (
    !Array.isArray(args) ||
    args.length === 0 ||
    args.some((arg) => typeof arg !== 'string' || arg.length === 0)
  ) {
    return 'args must be a non-empty array of non-empty strings.';
  }
  return null;
}

function delay(ms: number, signal?: AbortSignal): Promise<boolean> {
  return new Promise((resolve) => {
    if (signal?.aborted) {
      resolve(true);
      return;
    }
    const onAbort = () => {
      clearTimeout(timer);
      resolve(true);
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve(false);
    }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

function socketOpen(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = connect({ host: '127.0.0.1', port });
    const done = (open: boolean) => {
      socket.destroy();
      resolve(open);
    };
    socket.once('connect', () => done(true));
    socket.once('error', () => done(false));
  });
}

/** Poll 127.0.0.1:port every 200ms until it accepts a connection, the deadline passes, or abort. */
export const portOpen: PortOpenFn = async (port, { timeoutMs, signal }) => {
  const deadline = Date.now() + timeoutMs;
  while (!signal?.aborted) {
    if (await socketOpen(port)) return true;
    if (Date.now() >= deadline) return false;
    if (await delay(200, signal)) return false;
  }
  return false;
};

function readStatus(stdout: string): { port: number } | { error: string } {
  let value: unknown;
  try {
    value = JSON.parse(stdout);
  } catch {
    return { error: 'status stdout is not one JSON object' };
  }
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    return { error: 'status stdout is not one JSON object' };
  }
  const status = value as { running?: unknown; port?: unknown };
  if (status.running !== true) return { error: 'the slot is not running' };
  if (!Number.isInteger(status.port)) return { error: 'port is missing or is not a finite integer' };
  return { port: status.port as number };
}

export async function runPds(input: RunPdsInput): Promise<PdsResult> {
  const { args, connectSlot, env, homeExists, run, signal, portOpen, registerInterop } = input;
  const problem = argsProblem(args);
  if (problem) return reject(problem);
  const argv = args as string[];

  const blocked = argv.find((arg) => BLOCKED_ARGS.has(arg));
  if (blocked) {
    return reject(
      `Refused argument ${blocked}. The pds tool does not launch another agent or delete a base image.`,
    );
  }

  if (
    connectSlot !== undefined &&
    (!Number.isInteger(connectSlot) || connectSlot < MIN_SLOT || connectSlot > MAX_SLOT)
  ) {
    return reject(`connectSlot must be an integer from ${MIN_SLOT} through ${MAX_SLOT}.`);
  }

  const home = env.PDS_HOME;
  if (typeof home !== 'string' || home.length === 0 || !isAbsolute(home)) {
    return reject('PDS_HOME is missing or is not an absolute path.');
  }
  if (!homeExists(home)) {
    return reject('The checkout has no pyproject.toml.');
  }

  const command = pdsCommand(home, argv);
  const ran = await run(command, { timeoutMs: timeoutFor(argv), signal });
  if (ran.exitCode !== 0) {
    return finish({
      isError: true,
      exitCode: ran.exitCode,
      stdout: ran.stdout,
      stderr: ran.stderr,
      command,
      pdsHome: home,
      interop: null,
      unboundReason: `${INTEROP_SERVER} was not retargeted because the pds command did not exit 0.`,
    });
  }

  if (connectSlot === undefined) {
    return finish({
      exitCode: ran.exitCode,
      stdout: ran.stdout,
      stderr: ran.stderr,
      command,
      pdsHome: home,
      interop: null,
      unboundReason: `${INTEROP_SERVER} was not retargeted because connectSlot was not set.`,
    });
  }

  const statusCommand = pdsCommand(home, ['slot', String(connectSlot), 'status']);
  const status = await run(statusCommand, { timeoutMs: SHORT_TIMEOUT_MS, signal });
  const read = readStatus(typeof status.stdout === 'string' ? status.stdout : '');
  const fields = {
    exitCode: status.exitCode,
    stdout: status.stdout,
    stderr: status.stderr,
    command: statusCommand,
    pdsHome: home,
    firstExitCode: ran.exitCode,
  };
  if ('error' in read) {
    return finish({
      ...fields,
      isError: true,
      interop: null,
      unboundReason: `The first pds command already succeeded. ${INTEROP_SERVER} was not retargeted because ${read.error}.`,
    });
  }

  const open = await portOpen(read.port, { timeoutMs: SHORT_TIMEOUT_MS, signal });
  if (!open) {
    return finish({
      ...fields,
      isError: true,
      interop: null,
      unboundReason: `The first pds command already succeeded. ${INTEROP_SERVER} was not retargeted because SIS port ${read.port} did not accept a connection.`,
    });
  }

  const interop: InteropBinding = {
    server: INTEROP_SERVER,
    sisPort: String(read.port),
    slot: connectSlot,
  };
  registerInterop(interop);
  return finish({ ...fields, interop });
}
