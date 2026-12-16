import assert from 'node:assert/strict';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import type { RunOptions, RunResult } from '../run-command.js';
import {
  type ContextFs,
  excludeWithContextFile,
  localIsoSeconds,
  nodeContextFs,
  PDS_CONTEXT_AGENT,
  pdsContextFileText,
  previousPdsRoot,
  recordPdsContext,
} from './context-writer.js';

const NOW = new Date(2026, 11, 16, 10, 20, 30, 456);

function enoent(path: string): Error {
  return Object.assign(new Error(`ENOENT: no such file or directory, open '${path}'`), {
    code: 'ENOENT',
  });
}

/** In-memory fs: `links` maps a path to where writing it would really land. */
function fakeFs(files: Record<string, string> = {}, links: Record<string, string> = {}) {
  const written: Record<string, string> = {};
  const dirs: string[] = [];
  const fs: ContextFs = {
    readFile(path) {
      const text = written[path] ?? files[path];
      if (text === undefined) throw enoent(path);
      return text;
    },
    writeFile(path, text) {
      written[path] = text;
    },
    mkdir(path) {
      dirs.push(path);
    },
    realpath: (path) => path,
    resolveTarget: (path) => links[path] ?? path,
  };
  return { fs, written, dirs };
}

type GitReply = RunResult | Error;

function fakeGit(reply: GitReply) {
  const calls: string[][] = [];
  const run = async (argv: string[], _options: RunOptions): Promise<RunResult> => {
    calls.push(argv);
    if (reply instanceof Error) throw reply;
    return reply;
  };
  return { run, calls };
}

const notARepo: RunResult = { exitCode: 128, stdout: '', stderr: 'fatal: not a git repository' };

describe('localIsoSeconds', () => {
  it('formats local time to the second with the UTC offset', () => {
    const text = localIsoSeconds(NOW);
    assert.match(text, /^2026-12-16T10:20:30[+-]\d\d:\d\d$/);
    assert.equal(new Date(text).getTime(), new Date(2026, 11, 16, 10, 20, 30).getTime());
  });
});

describe('pdsContextFileText', () => {
  it('writes the pds keys in order, two-space indented, with a final newline', () => {
    const text = pdsContextFileText({
      slot: 2,
      sisPort: 8086,
      pdsRoot: '/opt/pds',
      updatedAt: '2026-12-16T10:20:30+09:00',
    });
    assert.equal(
      text,
      `${JSON.stringify(
        {
          agent: 'st',
          slot: 'slot2',
          pdsRoot: '/opt/pds',
          sisPort: 8086,
          updatedAt: '2026-12-16T10:20:30+09:00',
        },
        null,
        2,
      )}\n`,
    );
    assert.equal(PDS_CONTEXT_AGENT, 'st');
  });

  it('leaves pdsRoot out when it is unknown', () => {
    const value = JSON.parse(
      pdsContextFileText({ slot: 1, sisPort: 9091, updatedAt: '2026-12-16T10:20:30+09:00' }),
    );
    assert.deepEqual(Object.keys(value), ['agent', 'slot', 'sisPort', 'updatedAt']);
  });
});

describe('previousPdsRoot', () => {
  it('returns a string pdsRoot from a JSON object', () => {
    assert.equal(previousPdsRoot('{"pdsRoot": "/opt/pds", "slot": "bad"}'), '/opt/pds');
  });

  it('returns undefined for missing, non-string, or unparsable input', () => {
    assert.equal(previousPdsRoot('{"slot": "slot1"}'), undefined);
    assert.equal(previousPdsRoot('{"pdsRoot": 3}'), undefined);
    assert.equal(previousPdsRoot('not json'), undefined);
    assert.equal(previousPdsRoot('[]'), undefined);
  });
});

describe('excludeWithContextFile', () => {
  it('adds the line to an empty file', () => {
    assert.equal(excludeWithContextFile(''), 'pds-context.json\n');
  });

  it('appends after existing lines', () => {
    assert.equal(excludeWithContextFile('*.log\n'), '*.log\npds-context.json\n');
  });

  it('adds the missing final newline first', () => {
    assert.equal(excludeWithContextFile('*.log'), '*.log\npds-context.json\n');
  });

  it('returns null when the line is already there, ignoring trailing spaces', () => {
    assert.equal(excludeWithContextFile('*.log\npds-context.json  \n'), null);
    assert.equal(excludeWithContextFile('pds-context.json'), null);
  });

  it('does not count a different pattern as a match', () => {
    assert.equal(
      excludeWithContextFile('/pds-context.json\n'),
      '/pds-context.json\npds-context.json\n',
    );
  });
});

describe('recordPdsContext', () => {
  const path = '/work/repo/pds-context.json';

  it('creates the file and adds it to the git exclude file', async () => {
    const { fs, written, dirs } = fakeFs();
    const git = fakeGit({ exitCode: 0, stdout: '.git/info/exclude\n', stderr: '' });
    const result = await recordPdsContext(
      { path, slot: 2, sisPort: 8086, pdsRoot: '/opt/pds' },
      { fs, run: git.run, now: () => NOW },
    );
    assert.deepEqual(result, { written: true, warning: null });
    assert.deepEqual(JSON.parse(written[path]!), {
      agent: 'st',
      slot: 'slot2',
      pdsRoot: '/opt/pds',
      sisPort: 8086,
      updatedAt: localIsoSeconds(NOW),
    });
    assert.deepEqual(git.calls, [
      ['git', '-C', '/work/repo', 'rev-parse', '--git-path', 'info/exclude'],
    ]);
    assert.equal(written['/work/repo/.git/info/exclude'], 'pds-context.json\n');
    assert.deepEqual(dirs, ['/work/repo/.git/info']);
  });

  it('overwrites an existing file without keeping unknown fields', async () => {
    const { fs, written } = fakeFs({
      [path]: '{"agent": "claude", "slot": "slot1", "sisPort": 9091, "extra": true}',
    });
    await recordPdsContext(
      { path, slot: 3, sisPort: 9093, pdsRoot: '/opt/pds' },
      { fs, run: fakeGit(notARepo).run, now: () => NOW },
    );
    const value = JSON.parse(written[path]!);
    assert.equal(value.agent, 'st');
    assert.equal(value.slot, 'slot3');
    assert.equal(value.sisPort, 9093);
    assert.equal('extra' in value, false);
  });

  it('makes a relative pds home absolute', async () => {
    const { fs, written } = fakeFs();
    await recordPdsContext(
      { path, slot: 1, sisPort: 9091, pdsRoot: 'relative/pds' },
      { fs, run: fakeGit(notARepo).run, now: () => NOW },
    );
    assert.equal(JSON.parse(written[path]!).pdsRoot, join(process.cwd(), 'relative/pds'));
  });

  it('keeps the existing pdsRoot when the pds home is unknown', async () => {
    const { fs, written } = fakeFs({
      [path]: '{"agent": "claude", "slot": "slot1", "pdsRoot": "/old/pds", "sisPort": 9091}',
    });
    await recordPdsContext(
      { path, slot: 1, sisPort: 9091 },
      { fs, run: fakeGit(notARepo).run, now: () => NOW },
    );
    assert.equal(JSON.parse(written[path]!).pdsRoot, '/old/pds');
  });

  it('leaves pdsRoot out when neither the pds home nor an existing value is known', async () => {
    const { fs, written } = fakeFs();
    await recordPdsContext(
      { path, slot: 1, sisPort: 9091 },
      { fs, run: fakeGit(notARepo).run, now: () => NOW },
    );
    assert.equal('pdsRoot' in JSON.parse(written[path]!), false);
  });

  it('refuses a symlink that resolves outside the workdir', async () => {
    const { fs, written } = fakeFs({}, { [path]: '/etc/passwd' });
    const git = fakeGit(notARepo);
    const result = await recordPdsContext(
      { path, slot: 1, sisPort: 9091, pdsRoot: '/opt/pds' },
      { fs, run: git.run, now: () => NOW },
    );
    assert.match(
      result.warning ?? '',
      /Could not write \/work\/repo\/pds-context\.json: .*symlink/,
    );
    assert.equal(result.written, false);
    assert.deepEqual(written, {});
    assert.deepEqual(git.calls, []);
  });

  it('accepts a symlink that stays inside the workdir', async () => {
    const { fs, written } = fakeFs({}, { [path]: '/work/repo/sub/pds-context.json' });
    const result = await recordPdsContext(
      { path, slot: 1, sisPort: 9091 },
      { fs, run: fakeGit(notARepo).run, now: () => NOW },
    );
    assert.deepEqual(result, { written: true, warning: null });
    assert.ok(written[path]);
  });

  it('skips the exclude file when the line is already there', async () => {
    const exclude = '/work/repo/.git/info/exclude';
    const { fs, written } = fakeFs({ [exclude]: '# git ls-files\npds-context.json\n' });
    await recordPdsContext(
      { path, slot: 1, sisPort: 9091 },
      {
        fs,
        run: fakeGit({ exitCode: 0, stdout: `${exclude}\n`, stderr: '' }).run,
        now: () => NOW,
      },
    );
    assert.equal(exclude in written, false);
  });

  it('appends to an exclude file that lacks a final newline', async () => {
    const exclude = '/work/repo/.git/info/exclude';
    const { fs, written } = fakeFs({ [exclude]: '*.log' });
    await recordPdsContext(
      { path, slot: 1, sisPort: 9091 },
      { fs, run: fakeGit({ exitCode: 0, stdout: exclude, stderr: '' }).run, now: () => NOW },
    );
    assert.equal(written[exclude], '*.log\npds-context.json\n');
  });

  it('does nothing to git outside a repository', async () => {
    const { fs, written } = fakeFs();
    const result = await recordPdsContext(
      { path, slot: 1, sisPort: 9091 },
      { fs, run: fakeGit(notARepo).run, now: () => NOW },
    );
    assert.deepEqual(result, { written: true, warning: null });
    assert.deepEqual(Object.keys(written), [path]);
  });

  it('does nothing to git when git is missing', async () => {
    const { fs, written } = fakeFs();
    const missing = await recordPdsContext(
      { path, slot: 1, sisPort: 9091 },
      {
        fs,
        run: fakeGit({ exitCode: null, stdout: '', stderr: 'spawn git ENOENT' }).run,
        now: () => NOW,
      },
    );
    assert.deepEqual(missing, { written: true, warning: null });
    const thrown = await recordPdsContext(
      { path, slot: 1, sisPort: 9091 },
      { fs, run: fakeGit(new Error('spawn git ENOENT')).run, now: () => NOW },
    );
    assert.deepEqual(thrown, { written: true, warning: null });
    assert.deepEqual(Object.keys(written), [path]);
  });

  it('turns a write failure into a warning', async () => {
    const { fs } = fakeFs();
    fs.writeFile = () => {
      throw new Error('EACCES: permission denied');
    };
    const result = await recordPdsContext(
      { path, slot: 1, sisPort: 9091 },
      { fs, run: fakeGit(notARepo).run, now: () => NOW },
    );
    assert.deepEqual(result, {
      written: false,
      warning: `Could not write ${path}: EACCES: permission denied`,
    });
  });

  it('turns an exclude write failure into a warning', async () => {
    const { fs, written } = fakeFs();
    fs.mkdir = () => {
      throw new Error('EROFS: read-only file system');
    };
    const result = await recordPdsContext(
      { path, slot: 1, sisPort: 9091 },
      {
        fs,
        run: fakeGit({ exitCode: 0, stdout: '.git/info/exclude', stderr: '' }).run,
        now: () => NOW,
      },
    );
    assert.deepEqual(result, {
      written: true,
      warning: `Wrote ${path}, but could not add it to /work/repo/.git/info/exclude: EROFS: read-only file system`,
    });
    assert.ok(written[path]);
  });
});

describe('nodeContextFs.resolveTarget', () => {
  function tempDir(): string {
    return realpathSync(mkdtempSync(join(tmpdir(), 'st-pds-context-')));
  }

  it('returns the path itself for a missing file', () => {
    const dir = tempDir();
    assert.equal(
      nodeContextFs.resolveTarget(join(dir, 'pds-context.json')),
      join(dir, 'pds-context.json'),
    );
  });

  it('follows an existing symlink', () => {
    const dir = tempDir();
    const outside = tempDir();
    writeFileSync(join(outside, 'target.json'), '{}');
    symlinkSync(join(outside, 'target.json'), join(dir, 'pds-context.json'));
    assert.equal(
      nodeContextFs.resolveTarget(join(dir, 'pds-context.json')),
      join(outside, 'target.json'),
    );
  });

  it('follows a dangling symlink', () => {
    const dir = tempDir();
    symlinkSync('/nowhere/target.json', join(dir, 'pds-context.json'));
    assert.equal(
      nodeContextFs.resolveTarget(join(dir, 'pds-context.json')),
      '/nowhere/target.json',
    );
  });

  it('writes and reads through the real fs', () => {
    const dir = tempDir();
    const nested = join(dir, 'a', 'b');
    nodeContextFs.mkdir(nested);
    nodeContextFs.writeFile(join(nested, 'x'), 'hello');
    assert.equal(nodeContextFs.readFile(join(nested, 'x')), 'hello');
    assert.equal(readFileSync(join(nested, 'x'), 'utf8'), 'hello');
    mkdirSync(join(dir, 'c'));
    assert.equal(nodeContextFs.realpath(join(dir, 'c')), join(dir, 'c'));
  });
});
