import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { describe, it } from 'node:test';
import type { RunOptions } from '../run-command.js';
import { buildSkillsLock, formatSkillsLock } from './lock.js';
import {
  METEOR_REPO,
  nodeSkillsUpdateFs,
  PDS_REPO,
  PLUGIN_REPO,
  SKILLS_INSTALL_TIMEOUT_MS,
  SKILLS_PROBE_TIMEOUT_MS,
  SKILLS_RELEASE_TIMEOUT_MS,
  type SkillsUpdateFs,
  updateStSkills,
} from './tool.js';

const OLD_PLUGIN = 'v2.4.1';
const OLD_PDS = 'v1.3.1';
const OLD_METEOR = 'v1.0.0';
const NEW_PLUGIN = 'v2.5.0';
const NEW_PDS = 'v1.4.0';
const NEW_METEOR = 'v1.1.0';

function skillFile(name: string, repo: string, pin: string): string {
  return `---
name: ${name}
github-repo: https://github.com/${repo}
github-pinned: ${pin}
github-ref: refs/tags/${pin}
github-tree-sha: deadbeef
github-path: skills/${name}
---
# ${name}
`;
}

function setup(
  options: {
    missingGh?: boolean;
    helpExit?: number;
    tags?: Record<string, string>;
    releaseExit?: number;
    installExit?: (repo: string) => number;
    force?: boolean;
    confirm?: boolean | 'none';
    git?: boolean;
    lock?: string;
    eacces?: boolean;
    signal?: AbortSignal;
    /** Exit 0 without writing a skill for these repositories. */
    emptyInstall?: (repo: string) => boolean;
    /** The swap onto `skills/` and the restore both throw EXDEV. */
    renameExdev?: boolean;
  } = {},
) {
  const packageRoot = mkdtempSync(join(tmpdir(), 'st-skills-pkg-'));
  mkdirSync(join(packageRoot, 'skills', 'obsolete'), { recursive: true });
  writeFileSync(join(packageRoot, 'skills', 'obsolete', 'SKILL.md'), 'old obsolete');
  const lockText =
    options.lock ??
    `${JSON.stringify(
      {
        generatedBy: 'scripts/sync-skills.sh',
        sources: [
          { repository: PLUGIN_REPO, pin: OLD_PLUGIN, skills: ['obsolete'] },
          { repository: PDS_REPO, pin: OLD_PDS, skills: [] },
          { repository: METEOR_REPO, pin: OLD_METEOR, skills: [] },
        ],
        skills: [],
      },
      null,
      2,
    )}\n`;
  writeFileSync(join(packageRoot, 'skills.lock'), lockText);
  if (options.git) writeFileSync(join(packageRoot, '.git'), 'gitdir: /nowhere\n');

  const tags = options.tags ?? {
    [PLUGIN_REPO]: NEW_PLUGIN,
    [PDS_REPO]: NEW_PDS,
    [METEOR_REPO]: NEW_METEOR,
  };
  const runs: { argv: string[]; options: RunOptions }[] = [];
  const confirms: { title: string; message: string }[] = [];
  const temps: string[] = [];
  let renames = 0;
  const fs: SkillsUpdateFs = {
    ...nodeSkillsUpdateFs,
    mkdtemp(prefix) {
      const dir = nodeSkillsUpdateFs.mkdtemp(prefix);
      temps.push(dir);
      return dir;
    },
    rename(from, to) {
      renames += 1;
      if (options.renameExdev && renames >= 2) {
        const error = new Error('EXDEV: cross-device link not permitted') as NodeJS.ErrnoException;
        error.code = 'EXDEV';
        throw error;
      }
      nodeSkillsUpdateFs.rename(from, to);
    },
    writeText(path, text) {
      if (options.eacces && path.endsWith('skills.lock')) {
        const error = new Error('EACCES') as NodeJS.ErrnoException;
        error.code = 'EACCES';
        throw error;
      }
      nodeSkillsUpdateFs.writeText(path, text);
    },
  };
  const deps = {
    packageRoot,
    force: options.force ?? false,
    fs,
    signal: options.signal,
    run: async (argv: string[], runOptions: RunOptions) => {
      runs.push({ argv, options: runOptions });
      if (options.missingGh) return { exitCode: null, stdout: '', stderr: 'spawn gh ENOENT' };
      if (argv[1] === 'skill' && argv[2] === 'install' && argv[3] === '--help') {
        return {
          exitCode: options.helpExit ?? 0,
          stdout: '',
          stderr: options.helpExit ? 'unknown command' : '',
        };
      }
      if (argv[1] === 'release') {
        if (options.releaseExit)
          return { exitCode: options.releaseExit, stdout: '', stderr: 'no release' };
        const repo = argv[argv.indexOf('--repo') + 1] ?? '';
        const tag = tags[repo];
        if (!tag) return { exitCode: 1, stdout: '', stderr: `no tag for ${repo}` };
        return { exitCode: 0, stdout: `${JSON.stringify({ tagName: tag })}\n`, stderr: '' };
      }
      if (argv[1] === 'skill' && argv[2] === 'install') {
        const repo = argv[3] ?? '';
        const exit = options.installExit?.(repo) ?? 0;
        if (exit !== 0) return { exitCode: exit, stdout: '', stderr: `install ${repo} failed` };
        if (options.emptyInstall?.(repo)) return { exitCode: 0, stdout: '', stderr: '' };
        const dir = argv[argv.indexOf('--dir') + 1];
        const pin = argv[argv.indexOf('--pin') + 1];
        if (!dir || !pin) return { exitCode: 1, stdout: '', stderr: 'missing --dir or --pin' };
        const name =
          repo === PLUGIN_REPO
            ? 'kept'
            : repo === METEOR_REPO
              ? 'meteor-scope'
              : 'pharo-dev-spaces';
        mkdirSync(join(dir, name), { recursive: true });
        writeFileSync(join(dir, name, 'SKILL.md'), skillFile(name, repo, pin));
        return { exitCode: 0, stdout: '', stderr: '' };
      }
      return { exitCode: 1, stdout: '', stderr: `unexpected ${argv.join(' ')}` };
    },
  };
  if (options.confirm !== 'none') {
    Object.assign(deps, {
      confirm: async (title: string, message: string) => {
        confirms.push({ title, message });
        return options.confirm !== false;
      },
    });
  }
  return { packageRoot, deps, runs, confirms, temps, lockText };
}

function textOf(result: { content: { text?: string }[] }): string {
  return result.content.find((part) => part.text)?.text ?? '';
}

function installs(runs: { argv: string[] }[]): string[][] {
  return runs
    .filter((run) => run.argv[1] === 'skill' && run.argv[3] !== '--help')
    .map((run) => run.argv);
}

describe('updateStSkills', () => {
  it('tells the user to install gh and leaves skills untouched', async () => {
    const { packageRoot, deps, runs, temps } = setup({ missingGh: true });
    const result = await updateStSkills(deps);
    assert.match(textOf(result), /not installed/);
    assert.match(textOf(result), /https:\/\/cli\.github\.com/);
    assert.equal(
      readFileSync(join(packageRoot, 'skills', 'obsolete', 'SKILL.md'), 'utf8'),
      'old obsolete',
    );
    assert.equal(runs.length, 1);
    assert.equal(temps.length, 0);
  });

  it('tells the user to update GitHub CLI when gh skill is missing', async () => {
    const { packageRoot, deps, runs } = setup({ helpExit: 1 });
    const result = await updateStSkills(deps);
    assert.match(textOf(result), /gh skill/);
    assert.match(textOf(result), /https:\/\/cli\.github\.com/);
    assert.equal(
      runs.some((run) => run.argv[1] === 'release'),
      false,
    );
    assert.equal(
      readFileSync(join(packageRoot, 'skills', 'obsolete', 'SKILL.md'), 'utf8'),
      'old obsolete',
    );
  });

  it('refuses a development checkout and points at npm run sync-skills', async () => {
    const { packageRoot, deps, runs } = setup({ git: true });
    const result = await updateStSkills(deps);
    assert.match(textOf(result), /npm run sync-skills/);
    assert.match(textOf(result), new RegExp(packageRoot.replaceAll('/', '\\/')));
    assert.equal(
      runs.some((run) => run.argv[1] === 'release'),
      false,
    );
    assert.equal(
      readFileSync(join(packageRoot, 'skills', 'obsolete', 'SKILL.md'), 'utf8'),
      'old obsolete',
    );
  });

  it('reports already up to date without confirming or installing', async () => {
    const { deps, runs, confirms } = setup({
      tags: { [PLUGIN_REPO]: OLD_PLUGIN, [PDS_REPO]: OLD_PDS, [METEOR_REPO]: OLD_METEOR },
    });
    const result = await updateStSkills(deps);
    assert.match(textOf(result), /already up to date/);
    assert.match(textOf(result), new RegExp(OLD_PLUGIN));
    assert.match(textOf(result), new RegExp(OLD_PDS));
    assert.match(textOf(result), new RegExp(OLD_METEOR));
    assert.equal(confirms.length, 0);
    assert.equal(installs(runs).length, 0);
  });

  it('re-fetches when --force is set even if the pins match', async () => {
    const { deps, runs } = setup({
      tags: { [PLUGIN_REPO]: OLD_PLUGIN, [PDS_REPO]: OLD_PDS, [METEOR_REPO]: OLD_METEOR },
      force: true,
      confirm: 'none',
    });
    const result = await updateStSkills(deps);
    assert.doesNotMatch(textOf(result), /already up to date/);
    assert.equal(installs(runs).length, 3);
    assert.ok(installs(runs).every((argv) => argv.includes('--pin')));
  });

  it('does nothing when the user declines the confirm', async () => {
    const { packageRoot, deps, runs, confirms, lockText } = setup({ confirm: false });
    const result = await updateStSkills(deps);
    assert.equal(confirms.length, 1);
    assert.match(confirms[0]!.message, new RegExp(`${OLD_PLUGIN} → ${NEW_PLUGIN}`));
    assert.match(confirms[0]!.message, new RegExp(`${OLD_PDS} → ${NEW_PDS}`));
    assert.match(confirms[0]!.message, new RegExp(`${OLD_METEOR} → ${NEW_METEOR}`));
    assert.match(textOf(result), /not changed/);
    assert.equal(installs(runs).length, 0);
    assert.equal(readFileSync(join(packageRoot, 'skills.lock'), 'utf8'), lockText);
  });

  it('leaves the old skills directory intact when gh skill install fails', async () => {
    const { packageRoot, deps, temps, lockText } = setup({
      confirm: 'none',
      installExit: (repo) => (repo === PDS_REPO ? 1 : 0),
    });
    const result = await updateStSkills(deps);
    assert.match(textOf(result), /not changed/);
    assert.equal(
      readFileSync(join(packageRoot, 'skills', 'obsolete', 'SKILL.md'), 'utf8'),
      'old obsolete',
    );
    assert.equal(readFileSync(join(packageRoot, 'skills.lock'), 'utf8'), lockText);
    assert.ok(temps.length > 0);
    assert.ok(temps.every((dir) => !existsSync(dir)));
  });

  it('leaves skills untouched when the latest release cannot be read', async () => {
    const { packageRoot, deps, lockText } = setup({ releaseExit: 1 });
    const result = await updateStSkills(deps);
    assert.match(textOf(result), /not changed/);
    assert.equal(readFileSync(join(packageRoot, 'skills.lock'), 'utf8'), lockText);
  });

  it('leaves skills untouched when skills.lock cannot be read', async () => {
    const { packageRoot, deps, runs } = setup({ lock: '{' });
    const result = await updateStSkills(deps);
    assert.match(textOf(result), /skills\.lock/);
    assert.match(textOf(result), /not changed/);
    assert.equal(
      runs.some((run) => run.argv[1] === 'release'),
      false,
    );
    assert.equal(
      readFileSync(join(packageRoot, 'skills', 'obsolete', 'SKILL.md'), 'utf8'),
      'old obsolete',
    );
  });

  it('replaces skills, rewrites the lock, and drops skills removed upstream', async () => {
    const signal = new AbortController().signal;
    const { packageRoot, deps, runs, confirms, temps } = setup({ signal });
    const result = await updateStSkills(deps);
    const message = textOf(result);
    assert.match(message, /Updated 3 skills/);
    assert.match(message, new RegExp(`${OLD_PLUGIN} → ${NEW_PLUGIN}`));
    assert.match(message, new RegExp(`${OLD_PDS} → ${NEW_PDS}`));
    assert.match(message, new RegExp(`${OLD_METEOR} → ${NEW_METEOR}`));
    assert.match(message, /\/reload/);
    assert.equal(confirms.length, 1);
    assert.equal(existsSync(join(packageRoot, 'skills', 'obsolete')), false);
    assert.equal(existsSync(join(packageRoot, 'skills', 'kept', 'SKILL.md')), true);
    assert.equal(existsSync(join(packageRoot, 'skills', 'pharo-dev-spaces', 'SKILL.md')), true);
    assert.equal(existsSync(join(packageRoot, 'skills', 'meteor-scope', 'SKILL.md')), true);
    const written = readFileSync(join(packageRoot, 'skills.lock'), 'utf8');
    const rebuilt = formatSkillsLock(
      buildSkillsLock({
        skillsDir: join(packageRoot, 'skills'),
        sources: [
          { repo: PLUGIN_REPO, pin: NEW_PLUGIN },
          { repo: PDS_REPO, pin: NEW_PDS },
          { repo: METEOR_REPO, pin: NEW_METEOR },
        ],
        read: nodeSkillsUpdateFs,
      }),
    );
    assert.equal(written, rebuilt);
    assert.deepEqual(installs(runs), [
      [
        'gh',
        'skill',
        'install',
        PLUGIN_REPO,
        '--all',
        '--pin',
        NEW_PLUGIN,
        '--dir',
        join(temps[0]!, 'skills'),
      ],
      [
        'gh',
        'skill',
        'install',
        PDS_REPO,
        'pharo-dev-spaces',
        '--pin',
        NEW_PDS,
        '--dir',
        join(temps[0]!, 'skills'),
      ],
      [
        'gh',
        'skill',
        'install',
        METEOR_REPO,
        'meteor-scope',
        '--pin',
        NEW_METEOR,
        '--dir',
        join(temps[0]!, 'skills'),
      ],
    ]);
    assert.equal(runs[0]!.options.timeoutMs, SKILLS_PROBE_TIMEOUT_MS);
    assert.ok(
      runs
        .filter((run) => run.argv[1] === 'release')
        .every((run) => run.options.timeoutMs === SKILLS_RELEASE_TIMEOUT_MS),
    );
    assert.ok(installs(runs).length === 3);
    assert.ok(
      runs
        .filter((run) => run.argv.includes('--dir'))
        .every((run) => run.options.timeoutMs === SKILLS_INSTALL_TIMEOUT_MS),
    );
    assert.ok(runs.every((run) => run.options.signal === signal));
    assert.ok(temps.every((dir) => !existsSync(dir)));
    assert.doesNotMatch(message, /sudo/);
  });

  it('leaves the old skills in place when an install writes no skills', async () => {
    const { packageRoot, deps, temps, lockText } = setup({
      confirm: 'none',
      emptyInstall: () => true,
    });
    const result = await updateStSkills(deps);
    const message = textOf(result);
    assert.match(message, /not changed/);
    assert.doesNotMatch(message, /Updated /);
    assert.equal(
      readFileSync(join(packageRoot, 'skills', 'obsolete', 'SKILL.md'), 'utf8'),
      'old obsolete',
    );
    assert.equal(readFileSync(join(packageRoot, 'skills.lock'), 'utf8'), lockText);
    assert.ok(temps.every((dir) => !existsSync(dir)));
  });

  it('leaves the old skills in place when one source contributes no skills', async () => {
    const { packageRoot, deps, lockText } = setup({
      confirm: 'none',
      emptyInstall: (repo) => repo === PDS_REPO,
    });
    const result = await updateStSkills(deps);
    const message = textOf(result);
    assert.match(message, new RegExp(PDS_REPO));
    assert.match(message, /not changed/);
    assert.equal(
      readFileSync(join(packageRoot, 'skills', 'obsolete', 'SKILL.md'), 'utf8'),
      'old obsolete',
    );
    assert.equal(readFileSync(join(packageRoot, 'skills.lock'), 'utf8'), lockText);
    assert.equal(existsSync(join(packageRoot, 'skills', 'kept')), false);
  });

  it('stages the replacement inside the package so the swap stays on one filesystem', async () => {
    const { packageRoot, deps, temps } = setup({ confirm: 'none' });
    await updateStSkills(deps);
    assert.equal(temps.length, 1);
    assert.equal(dirname(temps[0]!), packageRoot);
    assert.match(basename(temps[0]!), /^\.st-skills-/);
    assert.equal(existsSync(temps[0]!), false);
  });

  it('keeps the previous skills when restoring them fails', async () => {
    const { deps, temps } = setup({ confirm: 'none', renameExdev: true });
    const result = await updateStSkills(deps);
    const message = textOf(result);
    const previous = join(temps[0]!, 'previous');
    assert.match(message, /EXDEV/);
    assert.match(message, new RegExp(previous.replaceAll('/', '\\/')));
    assert.doesNotMatch(message, /Updated /);
    assert.doesNotMatch(message, /Skills were not changed/);
    assert.equal(readFileSync(join(previous, 'obsolete', 'SKILL.md'), 'utf8'), 'old obsolete');
  });

  it('describes a forced reinstall of the current tags without a no-op arrow', async () => {
    const { deps, confirms, runs } = setup({
      tags: { [PLUGIN_REPO]: OLD_PLUGIN, [PDS_REPO]: OLD_PDS, [METEOR_REPO]: OLD_METEOR },
      force: true,
      confirm: false,
    });
    const result = await updateStSkills(deps);
    assert.equal(confirms.length, 1);
    assert.match(confirms[0]!.message, new RegExp(`reinstall ${PLUGIN_REPO} at ${OLD_PLUGIN}`));
    assert.match(confirms[0]!.message, new RegExp(`reinstall ${PDS_REPO} at ${OLD_PDS}`));
    assert.match(confirms[0]!.message, new RegExp(`reinstall ${METEOR_REPO} at ${OLD_METEOR}`));
    assert.doesNotMatch(confirms[0]!.message, /→/);
    assert.match(textOf(result), /not changed/);
    assert.equal(installs(runs).length, 0);
  });

  it('restores the old skills and names the package path when the lock write is EACCES', async () => {
    const { packageRoot, deps, temps, lockText } = setup({ confirm: 'none', eacces: true });
    const result = await updateStSkills(deps);
    const message = textOf(result);
    assert.match(message, new RegExp(packageRoot.replaceAll('/', '\\/')));
    assert.match(message, /EACCES/);
    assert.doesNotMatch(message, /sudo/);
    assert.equal(
      readFileSync(join(packageRoot, 'skills', 'obsolete', 'SKILL.md'), 'utf8'),
      'old obsolete',
    );
    assert.equal(readFileSync(join(packageRoot, 'skills.lock'), 'utf8'), lockText);
    assert.equal(existsSync(join(packageRoot, 'skills', 'kept')), false);
    assert.ok(temps.every((dir) => !existsSync(dir)));
  });
});
