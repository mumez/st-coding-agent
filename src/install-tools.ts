import { existsSync, mkdirSync, readdirSync, renameSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname } from 'node:path';
import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';
import { defaultToolHome, isToolHome, type ToolHomeSpec } from './homes.js';
import { truncateOutput } from './output.js';
import { widgetProgressSink, withProgress } from './progress.js';
import { type RunFn, runCommand } from './run-command.js';
import { commandMessageOptions } from './tool-command.js';

export const CLONE_TIMEOUT_MS = 600_000;

export type InstallFs = {
  exists: (path: string) => boolean;
  isEmptyDir: (path: string) => boolean;
  mkdirp: (path: string) => void;
  rename: (from: string, to: string) => void;
};

export const nodeInstallFs: InstallFs = {
  exists: existsSync,
  isEmptyDir: (path) => {
    try {
      return statSync(path).isDirectory() && readdirSync(path).length === 0;
    } catch {
      return false;
    }
  },
  mkdirp: (path) => {
    mkdirSync(path, { recursive: true });
  },
  rename: renameSync,
};

export type InstallDeps = {
  spec: ToolHomeSpec;
  userHome: string;
  env: NodeJS.ProcessEnv | Record<string, string | undefined>;
  fs: InstallFs;
  run: RunFn;
  /** Ask before moving an existing non-checkout aside. Absent when there is no UI: then refuse. */
  confirm?: (title: string, message: string) => Promise<boolean>;
  now?: () => Date;
  signal?: AbortSignal;
};

export type InstallResult = { ok: boolean; home: string | null; message: string };

function timestamp(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`;
}

function envNote(deps: InstallDeps): string {
  const value = deps.env[deps.spec.envVar];
  if (!value) return '';
  return ` Note: ${deps.spec.envVar}=${value} is set; it takes precedence when it points to a valid checkout.`;
}

/** Clone the tool into `~/.st/<dirName>`, never deleting anything that is already there. */
export async function installTool(deps: InstallDeps): Promise<InstallResult> {
  const { spec, fs } = deps;
  const target = defaultToolHome(spec, deps.userHome);

  if (isToolHome(target, spec, fs.exists)) {
    return {
      ok: true,
      home: target,
      message: `${spec.label} is already installed at ${target}. To update it, run /${spec.updateCommand}.${envNote(deps)}`,
    };
  }

  let backupNote = '';
  if (fs.exists(target) && !fs.isEmptyDir(target)) {
    const refusal = `${target} exists but is not a ${spec.label} checkout (no ${spec.marker}).`;
    if (!deps.confirm) {
      return {
        ok: false,
        home: null,
        message: `${refusal} Move it away, then run /${spec.installCommand} again.`,
      };
    }
    const backup = `${target}.bak-${timestamp((deps.now ?? (() => new Date()))())}`;
    const approved = await deps.confirm(
      `Install ${spec.label}`,
      `${refusal} Move it to ${backup} and clone ${spec.repoUrl}?`,
    );
    if (!approved) return { ok: false, home: null, message: `Cancelled. ${refusal}` };
    fs.rename(target, backup);
    backupNote = ` The previous ${target} was moved to ${backup}.`;
  }

  fs.mkdirp(dirname(target));
  const command = ['git', 'clone', '--depth', '1', spec.repoUrl, target];
  const ran = await deps.run(command, { timeoutMs: CLONE_TIMEOUT_MS, signal: deps.signal });
  if (ran.exitCode !== 0) {
    return {
      ok: false,
      home: null,
      message: `git clone exited ${ran.exitCode ?? 'null'}: ${JSON.stringify(command)}\n${truncateOutput(ran.stderr)}${backupNote}`,
    };
  }
  if (!isToolHome(target, spec, fs.exists)) {
    return {
      ok: false,
      home: null,
      message: `git clone finished, but ${target} has no ${spec.marker}.${backupNote}`,
    };
  }
  return {
    ok: true,
    home: target,
    message: `Installed ${spec.label} into ${target}.${backupNote}${envNote(deps)}`,
  };
}

/** Register `/<installCommand>`, which clones the tool and reports the result in the session. */
export function registerInstallCommand(pi: ExtensionAPI, spec: ToolHomeSpec): void {
  pi.registerCommand(spec.installCommand, {
    description: `Clone ${spec.label} into ~/.st/${spec.dirName} (${spec.repoUrl})`,
    handler: async (_text, ctx) => {
      const deps: InstallDeps = {
        spec,
        userHome: homedir(),
        env: process.env,
        fs: nodeInstallFs,
        run: runCommand,
        signal: ctx.signal,
      };
      if (ctx.hasUI) deps.confirm = (title, message) => ctx.ui.confirm(title, message);
      if (ctx.hasUI) ctx.ui.notify(`Installing ${spec.label}...`, 'info');
      const result = await withProgress(widgetProgressSink(ctx), `/${spec.installCommand}`, () =>
        installTool(deps),
      );
      if (ctx.hasUI) ctx.ui.notify(result.message, result.ok ? 'info' : 'error');
      pi.sendMessage(
        {
          customType: spec.installCommand,
          content: result.message,
          display: true,
          details: result,
        },
        commandMessageOptions(ctx),
      );
    },
  });
}
