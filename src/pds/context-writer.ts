import { mkdirSync, readFileSync, readlinkSync, realpathSync, writeFileSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import type { RunFn } from '../run-command.js';
import { PDS_CONTEXT_FILE } from '../workspace.js';

/**
 * Writing `pds-context.json` when st points smalltalk-interop at a slot, in the same format
 * `pds slot N <agent>` writes (pharo-dev-spaces `pds/context_file.py`). It is overwritten on
 * every connection and never deleted.
 */

/** The `agent` value st writes. */
export const PDS_CONTEXT_AGENT = 'st';

const GIT_TIMEOUT_MS = 10_000;

export type PdsContextFields = {
  slot: number;
  sisPort: number;
  pdsRoot?: string | undefined;
  updatedAt: string;
};

/** The file text: the pds keys in pds's order, `JSON.stringify(…, null, 2)` plus a newline. */
export function pdsContextFileText(fields: PdsContextFields): string {
  const value: Record<string, string | number> = {
    agent: PDS_CONTEXT_AGENT,
    slot: `slot${fields.slot}`,
  };
  if (fields.pdsRoot !== undefined) value.pdsRoot = fields.pdsRoot;
  value.sisPort = fields.sisPort;
  value.updatedAt = fields.updatedAt;
  return `${JSON.stringify(value, null, 2)}\n`;
}

function pad(value: number): string {
  return String(value).padStart(2, '0');
}

/** Local time to the second with its UTC offset, e.g. `2026-12-16T10:20:30+09:00`. */
export function localIsoSeconds(date: Date): string {
  const offset = -date.getTimezoneOffset();
  const sign = offset >= 0 ? '+' : '-';
  const abs = Math.abs(offset);
  const day = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  const time = `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
  return `${day}T${time}${sign}${pad(Math.floor(abs / 60))}:${pad(abs % 60)}`;
}

/** The `pdsRoot` string of an existing file, even one st otherwise ignores. */
export function previousPdsRoot(text: string): string | undefined {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return undefined;
  }
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const { pdsRoot } = value as Record<string, unknown>;
  return typeof pdsRoot === 'string' ? pdsRoot : undefined;
}

/**
 * The exclude file's new text with a `pds-context.json` line, or null when the line is already
 * there. Matches whole lines, ignoring trailing spaces as git does.
 */
export function excludeWithContextFile(existing: string): string | null {
  if (existing.split('\n').some((line) => line.trimEnd() === PDS_CONTEXT_FILE)) return null;
  const separator = existing === '' || existing.endsWith('\n') ? '' : '\n';
  return `${existing}${separator}${PDS_CONTEXT_FILE}\n`;
}

export type ContextFs = {
  /** Throws (ENOENT for a missing file) like `readFileSync`. */
  readFile(path: string): string;
  writeFile(path: string, text: string): void;
  /** Recursive `mkdir`. */
  mkdir(path: string): void;
  realpath(path: string): string;
  /** Where writing `path` would really land, following a symlink even when it dangles. */
  resolveTarget(path: string): string;
};

function isMissing(error: unknown): boolean {
  return (error as NodeJS.ErrnoException).code === 'ENOENT';
}

export const nodeContextFs: ContextFs = {
  readFile: (path) => readFileSync(path, 'utf8'),
  writeFile: (path, text) => writeFileSync(path, text),
  mkdir: (path) => {
    mkdirSync(path, { recursive: true });
  },
  realpath: (path) => realpathSync(path),
  resolveTarget(path) {
    try {
      return realpathSync(path);
    } catch (error) {
      if (!isMissing(error)) throw error;
    }
    let link: string;
    try {
      link = readlinkSync(path);
    } catch {
      return join(realpathSync(dirname(path)), basename(path));
    }
    return resolve(dirname(path), link);
  },
};

export type RecordPdsContextInput = {
  /** Absolute path of the `pds-context.json` to write. */
  path: string;
  slot: number;
  sisPort: number;
  /** The pds home st uses; when unknown, the existing file's `pdsRoot` is kept. */
  pdsRoot?: string | undefined;
};

export type RecordPdsContextDeps = {
  fs: ContextFs;
  run: RunFn;
  now: () => Date;
};

function readOrEmpty(fs: ContextFs, path: string): string {
  try {
    return fs.readFile(path);
  } catch (error) {
    if (isMissing(error)) return '';
    throw error;
  }
}

/** Add `pds-context.json` to `info/exclude`; returns a warning naming the exclude file on failure. */
async function excludeFromGit(
  path: string,
  workdir: string,
  deps: RecordPdsContextDeps,
): Promise<string | null> {
  let ran: Awaited<ReturnType<RunFn>>;
  try {
    ran = await deps.run(['git', '-C', workdir, 'rev-parse', '--git-path', 'info/exclude'], {
      timeoutMs: GIT_TIMEOUT_MS,
    });
  } catch {
    return null;
  }
  if (ran.exitCode !== 0) return null;
  const excludeFile = resolve(workdir, ran.stdout.trim());
  try {
    const next = excludeWithContextFile(readOrEmpty(deps.fs, excludeFile));
    if (next === null) return null;
    deps.fs.mkdir(dirname(excludeFile));
    deps.fs.writeFile(excludeFile, next);
    return null;
  } catch (error) {
    return `Wrote ${path}, but could not add it to ${excludeFile}: ${(error as Error).message}`;
  }
}

export type RecordPdsContextResult = {
  /** Whether `pds-context.json` itself was written. */
  written: boolean;
  warning: string | null;
};

/**
 * Write `pds-context.json` and add it to the repository's `info/exclude`. Never throws: a
 * failure, or a symlink that resolves outside the file's directory, becomes a warning. When only
 * the exclude step fails, the file still counts as written.
 */
export async function recordPdsContext(
  input: RecordPdsContextInput,
  deps: RecordPdsContextDeps,
): Promise<RecordPdsContextResult> {
  const { path } = input;
  const dir = dirname(path);
  try {
    const workdir = deps.fs.realpath(dir);
    const inside = relative(workdir, deps.fs.resolveTarget(path));
    if (inside === '' || inside === '..' || inside.startsWith(`..${sep}`) || isAbsolute(inside)) {
      throw new Error('a symlink resolves it outside the workdir');
    }
    const pdsRoot =
      input.pdsRoot === undefined
        ? previousPdsRoot(readOrEmpty(deps.fs, path))
        : resolve(input.pdsRoot);
    deps.fs.writeFile(
      path,
      pdsContextFileText({
        slot: input.slot,
        sisPort: input.sisPort,
        pdsRoot,
        updatedAt: localIsoSeconds(deps.now()),
      }),
    );
  } catch (error) {
    return { written: false, warning: `Could not write ${path}: ${(error as Error).message}` };
  }
  return { written: true, warning: await excludeFromGit(path, dir, deps) };
}
