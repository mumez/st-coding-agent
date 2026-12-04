import { isAbsolute, join } from 'node:path';
import { truncateOutput } from '../output.js';
import type { RunFn } from '../run-command.js';

export const SMALLTALK_CI_TIMEOUT_MS = 2_700_000;
const SMALLTALK_FLAGS: ReadonlySet<string> = new Set(['-s', '--smalltalk']);

export type SmalltalkCiDetails = {
  exitCode: number | null;
  stdout: string;
  stderr: string;
  command: string[];
  smalltalkCiHome: string | null;
};

export type SmalltalkCiResult = {
  content: { type: 'text'; text: string }[];
  details: SmalltalkCiDetails;
  isError?: true;
};

export type RunSmalltalkCiInput = {
  /** Argv after bin/smalltalkci. May be empty or omitted: `-s` and the `.ston` path have defaults. */
  args?: unknown;
  env: { SMALLTALK_CI_HOME?: string };
  /** Image used when args have no `-s` / `--smalltalk`. */
  defaultImage: string;
  /** `.smalltalk.ston` files found from cwd upward, nearest first. */
  discoveredStonPaths: string[];
  homeExists: (path: string) => boolean;
  fileExists: (path: string) => boolean;
  run: RunFn;
  signal?: AbortSignal;
};

function renderText(details: SmalltalkCiDetails): string {
  const exitCode = details.exitCode === null ? 'null' : String(details.exitCode);
  return [
    `Exit code ${exitCode}.`,
    `Command: ${JSON.stringify(details.command)}`,
    `cwd: ${details.smalltalkCiHome}`,
    'stdout:',
    details.stdout,
    'stderr:',
    details.stderr,
  ].join('\n');
}

function reject(reason: string): SmalltalkCiResult {
  return {
    isError: true,
    content: [{ type: 'text', text: reason }],
    details: { exitCode: null, stdout: '', stderr: '', command: [], smalltalkCiHome: null },
  };
}

function argsProblem(args: unknown): string | null {
  if (!Array.isArray(args) || args.some((arg) => typeof arg !== 'string' || arg.length === 0)) {
    return 'args must be an array of non-empty strings.';
  }
  return null;
}

function homeProblem(home: string | undefined, homeExists: (path: string) => boolean): string | null {
  if (typeof home !== 'string' || home.length === 0 || !isAbsolute(home)) {
    return 'SMALLTALK_CI_HOME is missing or is not an absolute path.';
  }
  if (!homeExists(home)) return `SMALLTALK_CI_HOME ${home} has no bin/smalltalkci.`;
  return null;
}

/**
 * Fill in the `.ston` path and the image name when they are omitted.
 * An explicit path or `-s` always wins over discovery and the default image.
 */
export function completeSmalltalkCiArgs(
  args: string[],
  defaultImage: string,
  discoveredStonPaths: string[],
): { args: string[] } | { problem: string } {
  let completed = [...args];

  const stonArgs = completed.filter((arg) => arg.endsWith('.ston'));
  const relative = stonArgs.find((arg) => !isAbsolute(arg));
  if (relative !== undefined) return { problem: `The .ston path ${relative} must be absolute.` };
  if (stonArgs.length > 1) {
    return {
      problem: `args must contain exactly one absolute path ending in .ston, found ${stonArgs.length}.`,
    };
  }
  if (stonArgs.length === 0) {
    const [only] = discoveredStonPaths;
    if (discoveredStonPaths.length === 0 || only === undefined) {
      return {
        problem:
          'No .smalltalk.ston was found from the working directory up to the git root. Pass an absolute .ston path.',
      };
    }
    if (discoveredStonPaths.length > 1) {
      return {
        problem: `Found several .smalltalk.ston files; pass one of them explicitly: ${discoveredStonPaths.join(', ')}`,
      };
    }
    completed.push(only);
  }

  const flagIndexes = completed.flatMap((arg, index) => (SMALLTALK_FLAGS.has(arg) ? [index] : []));
  if (flagIndexes.length === 0) {
    completed = ['-s', defaultImage, ...completed];
  } else {
    const bad = flagIndexes.some((index) => {
      const next = completed[index + 1];
      return next === undefined || next.startsWith('-');
    });
    if (bad) {
      return {
        problem: 'args must include -s or --smalltalk followed by a smalltalkCI image name such as Pharo64-14.',
      };
    }
  }
  return { args: completed };
}

export async function runSmalltalkCi(input: RunSmalltalkCiInput): Promise<SmalltalkCiResult> {
  const { env, defaultImage, discoveredStonPaths, homeExists, fileExists, run, signal } = input;
  const rawArgs = input.args ?? [];
  const problem = argsProblem(rawArgs);
  if (problem) return reject(problem);
  const args = rawArgs as string[];
  if (args.includes('--headful')) {
    return reject('Refused --headful. It leaves the VM open, so the tool would not finish.');
  }

  const home = env.SMALLTALK_CI_HOME;
  const missingHome = homeProblem(home, homeExists);
  if (missingHome || home === undefined) return reject(missingHome ?? 'SMALLTALK_CI_HOME is missing.');

  const completed = completeSmalltalkCiArgs(args, defaultImage, discoveredStonPaths);
  if ('problem' in completed) return reject(completed.problem);

  const stonPath = completed.args.find((arg) => arg.endsWith('.ston'))!;
  if (!fileExists(stonPath)) return reject(`The ston file ${stonPath} does not exist.`);

  const command = ['bash', join(home, 'bin/smalltalkci'), ...completed.args];
  const ran = await run(command, { cwd: home, timeoutMs: SMALLTALK_CI_TIMEOUT_MS, signal });
  const details: SmalltalkCiDetails = {
    exitCode: ran.exitCode ?? null,
    stdout: truncateOutput(ran.stdout),
    stderr: truncateOutput(ran.stderr),
    command,
    smalltalkCiHome: home,
  };
  const result: SmalltalkCiResult = {
    content: [{ type: 'text', text: renderText(details) }],
    details,
  };
  if (details.exitCode !== 0) result.isError = true;
  return result;
}
