import { existsSync, realpathSync } from 'node:fs';
import { homedir } from 'node:os';
import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';
import { defaultToolHome, isToolHome, resolveToolHome, type ToolHomeSpec } from './homes.js';
import { truncateOutput } from './output.js';
import { type RunFn, runCommand } from './run-command.js';
import { isProblem, type Problem, splitCommandLine } from './slash-commands.js';
import { registerToolCommand } from './tool-command.js';

const GIT_TIMEOUT_MS = 30_000;
export const FETCH_TIMEOUT_MS = 600_000;

export type UpdateFs = {
  exists: (path: string) => boolean;
  realpath: (path: string) => string;
};

export const nodeUpdateFs: UpdateFs = {
  exists: existsSync,
  realpath: realpathSync,
};

export type UpdateDeps = {
  spec: ToolHomeSpec;
  userHome: string;
  env: NodeJS.ProcessEnv | Record<string, string | undefined>;
  fs: UpdateFs;
  run: RunFn;
  signal?: AbortSignal;
};

export type UpdateResult = {
  ok: boolean;
  home: string | null;
  updated: boolean;
  message: string;
};

export type UpdateToolRequest = Record<string, never>;

/** `/update-*` takes no arguments. */
export function updateToolRequest(text: string, spec: ToolHomeSpec): UpdateToolRequest | Problem {
  const split = splitCommandLine(text);
  if (isProblem(split)) return split;
  if (split.tokens.length === 0) return {};
  return {
    problem: `Unexpected arguments: ${split.tokens.join(' ')}. Usage: /${spec.updateCommand}`,
  };
}

function envNote(deps: UpdateDeps, target: string): string {
  const value = deps.env[deps.spec.envVar];
  if (!value) return '';
  const resolved = resolveToolHome(deps.spec, deps.env, deps.userHome, deps.fs.exists);
  if ('home' in resolved && resolved.source === 'env' && resolved.home !== target) {
    return ` Note: ${deps.spec.envVar}=${value} is set; st uses that checkout. This command updates ${target} only.`;
  }
  return ` Note: ${deps.spec.envVar}=${value} is set; it takes precedence when it points to a valid checkout.`;
}

function fail(home: string | null, message: string, updated = false): UpdateResult {
  return { ok: false, home, updated, message };
}

function samePath(fs: UpdateFs, left: string, right: string): boolean {
  try {
    return fs.realpath(left) === fs.realpath(right);
  } catch {
    return false;
  }
}

function gitArgv(target: string, args: string[]): string[] {
  return ['git', '-C', target, ...args];
}

async function git(
  deps: UpdateDeps,
  target: string,
  args: string[],
  timeoutMs: number,
): Promise<{ exitCode: number | null; stdout: string; stderr: string }> {
  return deps.run(gitArgv(target, args), { timeoutMs, signal: deps.signal });
}

function gitFailed(
  target: string,
  args: string[],
  ran: { exitCode: number | null; stderr: string },
): UpdateResult {
  return fail(
    target,
    `git ${args.join(' ')} exited ${ran.exitCode ?? 'null'}: ${JSON.stringify(gitArgv(target, args))}\n${truncateOutput(ran.stderr)}`,
  );
}

/**
 * Fast-forward the `~/.st/<dirName>` checkout. Never updates an env-var home, never
 * force-updates, and never deletes or resets local work.
 */
export async function updateTool(deps: UpdateDeps): Promise<UpdateResult> {
  const { spec, fs } = deps;
  const target = defaultToolHome(spec, deps.userHome);
  const note = envNote(deps, target);

  if (!isToolHome(target, spec, fs.exists)) {
    return fail(
      null,
      `${spec.label} is not installed at ${target}. Run /${spec.installCommand} first.${note}`,
    );
  }

  // `--is-inside-work-tree` is true for any enclosing repo (for example a git-tracked $HOME).
  // Require the checkout root itself so fetch/merge cannot move that outer repository.
  const top = await git(deps, target, ['rev-parse', '--show-toplevel'], GIT_TIMEOUT_MS);
  if (top.exitCode !== 0 || !samePath(fs, top.stdout.trim(), target)) {
    return fail(
      target,
      `${target} is a ${spec.label} checkout but not a git repository. Update it yourself, or move it away and run /${spec.installCommand}.${note}`,
    );
  }

  const status = await git(deps, target, ['status', '--porcelain'], GIT_TIMEOUT_MS);
  if (status.exitCode !== 0) return gitFailed(target, ['status', '--porcelain'], status);
  if (status.stdout.trim() !== '') {
    return fail(
      target,
      `${target} has local changes. Commit, stash, or discard them, then run /${spec.updateCommand} again. Nothing was changed.${note}`,
    );
  }

  const branch = await git(deps, target, ['symbolic-ref', '--short', 'HEAD'], GIT_TIMEOUT_MS);
  if (branch.exitCode !== 0 || branch.stdout.trim() === '') {
    return fail(
      target,
      `${target} is in detached HEAD. Check out a branch, then run /${spec.updateCommand} again.${note}`,
    );
  }
  const branchName = branch.stdout.trim();

  const before = await git(deps, target, ['rev-parse', 'HEAD'], GIT_TIMEOUT_MS);
  if (before.exitCode !== 0) return gitFailed(target, ['rev-parse', 'HEAD'], before);
  const beforeShort = await git(deps, target, ['rev-parse', '--short', 'HEAD'], GIT_TIMEOUT_MS);
  if (beforeShort.exitCode !== 0) {
    return gitFailed(target, ['rev-parse', '--short', 'HEAD'], beforeShort);
  }

  const origin = await git(deps, target, ['remote', 'get-url', 'origin'], GIT_TIMEOUT_MS);
  if (origin.exitCode !== 0) {
    return fail(
      target,
      `${target} has no origin remote. Add origin, then run /${spec.updateCommand} again.${note}`,
    );
  }

  // Fetch without --depth 1: a depth-1 fetch of a new tip leaves a shallow clone unable to
  // fast-forward ("refusing to merge unrelated histories"). A plain fetch keeps a shallow
  // clone shallow and a full clone full.
  const fetchArgs = ['fetch', 'origin', branchName];
  const fetched = await git(deps, target, fetchArgs, FETCH_TIMEOUT_MS);
  if (fetched.exitCode !== 0) return gitFailed(target, fetchArgs, fetched);

  const mergeArgs = ['merge', '--ff-only', '--no-edit', 'FETCH_HEAD'];
  const merged = await git(deps, target, mergeArgs, GIT_TIMEOUT_MS);
  if (merged.exitCode !== 0) {
    return fail(
      target,
      `${target} could not fast-forward. The checkout was left unchanged.\n${truncateOutput(merged.stderr || merged.stdout)}${note}`,
    );
  }

  const after = await git(deps, target, ['rev-parse', 'HEAD'], GIT_TIMEOUT_MS);
  if (after.exitCode !== 0) return gitFailed(target, ['rev-parse', 'HEAD'], after);
  const afterShort = await git(deps, target, ['rev-parse', '--short', 'HEAD'], GIT_TIMEOUT_MS);
  if (afterShort.exitCode !== 0) {
    return gitFailed(target, ['rev-parse', '--short', 'HEAD'], afterShort);
  }
  const updated = before.stdout.trim() !== after.stdout.trim();

  if (!isToolHome(target, spec, fs.exists)) {
    return fail(target, `Update finished, but ${target} has no ${spec.marker}.${note}`, updated);
  }

  if (!updated) {
    return {
      ok: true,
      home: target,
      updated: false,
      message: `${spec.label} at ${target} is already up to date (${afterShort.stdout.trim()}).${note}`,
    };
  }
  return {
    ok: true,
    home: target,
    updated: true,
    message: `Updated ${spec.label} at ${target} from ${beforeShort.stdout.trim()} to ${afterShort.stdout.trim()}.${note}`,
  };
}

/** Register `/<updateCommand>`, which fast-forwards the `~/.st` checkout. There is no LLM tool. */
export function registerUpdateCommand(pi: ExtensionAPI, spec: ToolHomeSpec): void {
  registerToolCommand(pi, {
    name: spec.updateCommand,
    description: `Fast-forward the ${spec.label} checkout in ~/.st/${spec.dirName}`,
    parse: (text) => updateToolRequest(text, spec),
    execute: async (_request, signal) => {
      const result = await updateTool({
        spec,
        userHome: homedir(),
        env: process.env,
        fs: nodeUpdateFs,
        run: runCommand,
        signal,
      });
      return { content: [{ type: 'text', text: result.message }], details: result };
    },
  });
}
