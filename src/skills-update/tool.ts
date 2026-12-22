import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { truncateOutput } from '../output.js';
import type { RunFn, RunResult } from '../run-command.js';
import type { ToolCommandResult } from '../tool-command.js';
import {
  buildSkillsLock,
  formatSkillsLock,
  METEOR_REPO,
  PDS_REPO,
  PLUGIN_REPO,
  type SkillsLock,
  type SkillsLockReader,
} from './lock.js';

export { METEOR_REPO, PDS_REPO, PLUGIN_REPO };
export const PDS_SKILL = 'pharo-dev-spaces';
export const METEOR_SKILL = 'meteor-scope';
export const GH_INSTALL_URL = 'https://cli.github.com';
export const SKILLS_PROBE_TIMEOUT_MS = 30_000;
export const SKILLS_RELEASE_TIMEOUT_MS = 60_000;
export const SKILLS_INSTALL_TIMEOUT_MS = 600_000;

export type SkillsUpdateFs = SkillsLockReader & {
  exists: (path: string) => boolean;
  writeText: (path: string, text: string) => void;
  mkdir: (path: string) => void;
  rename: (from: string, to: string) => void;
  remove: (path: string) => void;
  mkdtemp: (prefix: string) => string;
};

export const nodeSkillsUpdateFs: SkillsUpdateFs = {
  exists: existsSync,
  readText: (path) => readFileSync(path, 'utf8'),
  listSkillDirs: (skillsDir) =>
    readdirSync(skillsDir)
      .filter((name) => !name.startsWith('.') && existsSync(join(skillsDir, name, 'SKILL.md')))
      .sort(),
  writeText: (path, text) => {
    writeFileSync(path, text);
  },
  mkdir: (path) => {
    mkdirSync(path, { recursive: true });
  },
  rename: renameSync,
  remove: (path) => {
    rmSync(path, { recursive: true, force: true });
  },
  mkdtemp: mkdtempSync,
};

export type UpdateStSkillsDeps = {
  packageRoot: string;
  force: boolean;
  run: RunFn;
  fs: SkillsUpdateFs;
  /** Present only when the session has a UI. Absent means proceed without asking. */
  confirm?: (title: string, message: string) => Promise<boolean>;
  signal?: AbortSignal;
};

type Change = { repo: string; from: string; to: string };
type Pins = { plugin: string; pds: string; meteor: string };

function result(text: string, details: Record<string, unknown> = {}): ToolCommandResult {
  return { content: [{ type: 'text', text }], details };
}

function errnoCode(error: unknown): string | undefined {
  if (error && typeof error === 'object' && 'code' in error && typeof error.code === 'string')
    return error.code;
  return undefined;
}

function isPermission(error: unknown): boolean {
  const code = errnoCode(error);
  return code === 'EACCES' || code === 'EPERM';
}

function isMissingGh(ran: RunResult): boolean {
  return ran.exitCode === null && /ENOENT|not found/i.test(ran.stderr);
}

function commandFailure(argv: string[], ran: RunResult): string {
  const detail = truncateOutput(ran.stderr).trim();
  return [
    `gh failed (${ran.exitCode ?? 'null'}): ${JSON.stringify(argv)}`,
    detail,
    'Skills were not changed.',
  ]
    .filter((line) => line.length > 0)
    .join('\n');
}

function failureText(packageRoot: string, error: unknown, restoreNote: string): string {
  const code = errnoCode(error);
  const head = isPermission(error)
    ? `Cannot write ${packageRoot} (${code}).`
    : `Failed to replace skills in ${packageRoot}: ${error instanceof Error ? error.message : String(error)}`;
  return restoreNote ? `${head}\n${restoreNote}` : `${head}\nSkills were not changed.`;
}

function changeLines(changes: Change[]): string {
  return changes
    .map((change) =>
      change.from === change.to
        ? `reinstall ${change.repo} at ${change.from}`
        : `${change.repo} ${change.from} → ${change.to}`,
    )
    .join('\n');
}

function readPins(fs: SkillsUpdateFs, packageRoot: string): Pins | { problem: string } {
  const path = join(packageRoot, 'skills.lock');
  const problem = `Cannot read ${path}. Skills were not changed.`;
  let parsed: unknown;
  try {
    parsed = JSON.parse(fs.readText(path));
  } catch {
    return { problem };
  }
  const sources = (parsed as SkillsLock).sources;
  if (!Array.isArray(sources)) return { problem };
  const pin = (repo: string) => {
    const source = sources.find((entry) => entry?.repository === repo);
    return typeof source?.pin === 'string' && source.pin.length > 0 ? source.pin : null;
  };
  const plugin = pin(PLUGIN_REPO);
  const pds = pin(PDS_REPO);
  const meteor = pin(METEOR_REPO);
  if (!plugin || !pds || !meteor) return { problem };
  return { plugin, pds, meteor };
}

function readTag(stdout: string): string | null {
  try {
    const parsed = JSON.parse(stdout) as { tagName?: unknown };
    return typeof parsed.tagName === 'string' && parsed.tagName.length > 0 ? parsed.tagName : null;
  } catch {
    return null;
  }
}

function installArgv(repo: string, pin: string, dir: string): string[] {
  if (repo === PLUGIN_REPO)
    return ['gh', 'skill', 'install', repo, '--all', '--pin', pin, '--dir', dir];
  if (repo === METEOR_REPO)
    return ['gh', 'skill', 'install', repo, METEOR_SKILL, '--pin', pin, '--dir', dir];
  return ['gh', 'skill', 'install', repo, PDS_SKILL, '--pin', pin, '--dir', dir];
}

function restore(
  fs: SkillsUpdateFs,
  skillsDir: string,
  backup: string,
  moved: boolean,
  swapped: boolean,
): string {
  try {
    if (swapped && fs.exists(skillsDir)) fs.remove(skillsDir);
    if (moved && fs.exists(backup)) fs.rename(backup, skillsDir);
    return '';
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    return `Previous skills remain at ${backup}: ${detail}`;
  }
}

/**
 * Replace the package `skills/` directory with the latest release tags.
 * Checkouts that contain `.git` are refused so a development tree keeps using `npm run sync-skills`.
 */
export async function updateStSkills(deps: UpdateStSkillsDeps): Promise<ToolCommandResult> {
  const helpArgv = ['gh', 'skill', 'install', '--help'];
  const help = await deps.run(helpArgv, {
    timeoutMs: SKILLS_PROBE_TIMEOUT_MS,
    signal: deps.signal,
  });
  if (isMissingGh(help)) {
    return result(
      `GitHub CLI (gh) is not installed. Install it from ${GH_INSTALL_URL} and try again.`,
      { ok: false },
    );
  }
  if (help.exitCode !== 0) {
    return result(
      `This GitHub CLI does not provide gh skill. Update GitHub CLI: ${GH_INSTALL_URL}`,
      { ok: false },
    );
  }

  if (deps.fs.exists(join(deps.packageRoot, '.git'))) {
    return result(
      `This package (${deps.packageRoot}) is a development checkout. Update skills with npm run sync-skills.`,
      { ok: false },
    );
  }

  const pins = readPins(deps.fs, deps.packageRoot);
  if ('problem' in pins) return result(pins.problem, { ok: false });

  const latest: { repo: string; from: string; to: string | null; failure?: string }[] = [];
  for (const source of [
    { repo: PLUGIN_REPO, from: pins.plugin },
    { repo: PDS_REPO, from: pins.pds },
    { repo: METEOR_REPO, from: pins.meteor },
  ]) {
    const argv = ['gh', 'release', 'view', '--repo', source.repo, '--json', 'tagName'];
    const ran = await deps.run(argv, { timeoutMs: SKILLS_RELEASE_TIMEOUT_MS, signal: deps.signal });
    const tag = ran.exitCode === 0 ? readTag(ran.stdout) : null;
    if (!tag) {
      latest.push({ ...source, to: null, failure: commandFailure(argv, ran) });
      break;
    }
    latest.push({ ...source, to: tag });
  }
  const failed = latest.find((entry) => entry.failure);
  if (failed?.failure) return result(failed.failure, { ok: false });

  const changes: Change[] = latest.map((entry) => ({
    repo: entry.repo,
    from: entry.from,
    to: entry.to!,
  }));
  if (!deps.force && changes.every((change) => change.from === change.to)) {
    const described = changes.map((change) => `${change.repo}@${change.from}`).join(', ');
    return result(`Skills are already up to date: ${described}.`, { ok: true, updated: false });
  }

  if (deps.confirm) {
    const approved = await deps.confirm('Update st skills', changeLines(changes));
    if (!approved)
      return result('Update cancelled. Skills were not changed.', { ok: false, updated: false });
  }

  return replaceSkills(deps, changes);
}

async function replaceSkills(
  deps: UpdateStSkillsDeps,
  changes: Change[],
): Promise<ToolCommandResult> {
  const skillsDir = join(deps.packageRoot, 'skills');
  const lockPath = join(deps.packageRoot, 'skills.lock');
  let tmp: string | undefined;
  let moved = false;
  let swapped = false;
  let preserveTmp = false;
  let outcome: ToolCommandResult | undefined;
  try {
    // Stage beside skills/ so rename stays on one filesystem. os.tmpdir() can be another mount.
    tmp = deps.fs.mkdtemp(join(deps.packageRoot, '.st-skills-'));
    const staging = join(tmp, 'skills');
    const backup = join(tmp, 'previous');
    deps.fs.mkdir(staging);
    for (const change of changes) {
      const argv = installArgv(change.repo, change.to, staging);
      const ran = await deps.run(argv, {
        timeoutMs: SKILLS_INSTALL_TIMEOUT_MS,
        signal: deps.signal,
      });
      if (ran.exitCode !== 0) {
        outcome = result(commandFailure(argv, ran), { ok: false });
        break;
      }
    }
    if (!outcome) {
      const plugin = changes.find((change) => change.repo === PLUGIN_REPO);
      const pds = changes.find((change) => change.repo === PDS_REPO);
      const meteor = changes.find((change) => change.repo === METEOR_REPO);
      const lock = buildSkillsLock({
        skillsDir: staging,
        pluginPin: plugin?.to ?? '',
        pdsPin: pds?.to ?? '',
        meteorPin: meteor?.to ?? '',
        read: deps.fs,
      });
      const missing = lock.sources
        .filter((source) => source.skills.length === 0)
        .map((source) => source.repository);
      if (missing.length > 0) {
        outcome = result(
          `gh skill install produced no skills for ${missing.join(', ')}.\nSkills were not changed.`,
          { ok: false },
        );
      } else {
        if (deps.fs.exists(skillsDir)) {
          deps.fs.rename(skillsDir, backup);
          moved = true;
        }
        deps.fs.rename(staging, skillsDir);
        swapped = true;
        deps.fs.writeText(lockPath, formatSkillsLock(lock));
        outcome = result(
          [
            `Updated ${lock.skills.length} skills.`,
            changeLines(changes),
            'Restart the session or run /reload before the new skills take effect.',
          ].join('\n'),
          { ok: true, updated: true, skills: lock.skills.length },
        );
      }
    }
  } catch (error) {
    const restoreNote = tmp
      ? restore(deps.fs, skillsDir, join(tmp, 'previous'), moved, swapped)
      : '';
    preserveTmp = restoreNote.length > 0;
    outcome = result(failureText(deps.packageRoot, error, restoreNote), { ok: false });
  }
  if (tmp && !preserveTmp) {
    try {
      deps.fs.remove(tmp);
    } catch (error) {
      if (outcome && (outcome.details as { ok?: boolean }).ok === true) {
        const code = errnoCode(error);
        const note = isPermission(error)
          ? `Cannot remove the previous skills directory (${code}).`
          : `Could not remove the temporary directory: ${error instanceof Error ? error.message : String(error)}`;
        const text = outcome.content.find((part) => part.text)?.text ?? '';
        outcome = result(`${text}\n${note}`, { ok: true, updated: true, cleanup: false });
      }
    }
  }
  return (
    outcome ??
    result(`Failed to replace skills in ${deps.packageRoot}.\nSkills were not changed.`, {
      ok: false,
    })
  );
}
