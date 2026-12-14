import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import {
  findWorkspaceMarkers,
  type WorkspaceMarkers,
  workspacePromptParagraph,
} from './workspace.js';

function tempTree(): string {
  return realpathSync(mkdtempSync(join(tmpdir(), 'st-ws-')));
}

function touch(path: string): void {
  writeFileSync(path, '');
}

describe('findWorkspaceMarkers', () => {
  it('finds nothing in a git repo without markers and stops at the git root', () => {
    const root = tempTree();
    const repo = join(root, 'repo');
    mkdirSync(join(repo, '.git'), { recursive: true });
    touch(join(root, '.smalltalk.ston'));
    touch(join(root, 'pds.json'));
    touch(join(root, 'pds-context.json'));
    const markers = findWorkspaceMarkers(repo);
    assert.deepEqual(markers, {
      searchRoot: repo,
      stonPaths: [],
      pdsJson: null,
      pdsContext: null,
    });
  });

  it('finds one .smalltalk.ston and pds.json at the git root from a subdirectory', () => {
    const repo = tempTree();
    mkdirSync(join(repo, '.git'));
    mkdirSync(join(repo, 'src', 'Foo'), { recursive: true });
    touch(join(repo, '.smalltalk.ston'));
    touch(join(repo, 'pds.json'));
    touch(join(repo, 'pds-context.json'));
    const markers = findWorkspaceMarkers(join(repo, 'src', 'Foo'));
    assert.deepEqual(markers, {
      searchRoot: repo,
      stonPaths: [join(repo, '.smalltalk.ston')],
      pdsJson: join(repo, 'pds.json'),
      pdsContext: join(repo, 'pds-context.json'),
    });
  });

  it('collects many .smalltalk.ston files nearest-first and prefers the nearest pds.json', () => {
    const repo = tempTree();
    const sub = join(repo, 'packages', 'a');
    mkdirSync(sub, { recursive: true });
    touch(join(repo, '.git')); // a worktree/submodule uses a .git file
    touch(join(repo, '.smalltalk.ston'));
    touch(join(repo, 'pds.json'));
    touch(join(sub, '.smalltalk.ston'));
    touch(join(sub, 'pds.json'));
    touch(join(repo, 'pds-context.json'));
    touch(join(sub, 'pds-context.json'));
    const markers = findWorkspaceMarkers(sub);
    assert.deepEqual(markers.stonPaths, [
      join(sub, '.smalltalk.ston'),
      join(repo, '.smalltalk.ston'),
    ]);
    assert.equal(markers.pdsJson, join(sub, 'pds.json'));
    assert.equal(markers.pdsContext, join(sub, 'pds-context.json'));
    assert.equal(markers.searchRoot, repo);
  });

  it('ignores directories named like markers', () => {
    const repo = tempTree();
    mkdirSync(join(repo, '.git'));
    mkdirSync(join(repo, '.smalltalk.ston'));
    mkdirSync(join(repo, 'pds.json'));
    mkdirSync(join(repo, 'pds-context.json'));
    assert.deepEqual(findWorkspaceMarkers(repo).stonPaths, []);
    assert.equal(findWorkspaceMarkers(repo).pdsJson, null);
    assert.equal(findWorkspaceMarkers(repo).pdsContext, null);
  });

  it('walks to the filesystem root outside a git repo', () => {
    const dir = tempTree();
    touch(join(dir, '.smalltalk.ston'));
    const markers = findWorkspaceMarkers(join(dir));
    assert.equal(markers.searchRoot, '/');
    assert.equal(markers.stonPaths[0], join(dir, '.smalltalk.ston'));
  });

  it('resolves a relative cwd to absolute paths', () => {
    const markers = findWorkspaceMarkers('.');
    assert.ok(markers.searchRoot.startsWith('/'));
  });
});

describe('workspacePromptParagraph', () => {
  it('returns null when no markers were found', () => {
    assert.equal(
      workspacePromptParagraph({
        searchRoot: '/r',
        stonPaths: [],
        pdsJson: null,
        pdsContext: null,
      }),
      null,
    );
  });

  it('mentions the single .ston and pds.json with absolute paths', () => {
    const markers: WorkspaceMarkers = {
      searchRoot: '/r',
      stonPaths: ['/r/.smalltalk.ston'],
      pdsJson: '/r/pds.json',
      pdsContext: null,
    };
    const text = workspacePromptParagraph(markers)!;
    assert.match(text, /\/r\/\.smalltalk\.ston/);
    assert.match(text, /\/r\/pds\.json/);
    assert.match(text, /smalltalkci/);
    assert.match(text, /pds/);
  });

  it('lists every .ston when there are many and asks for an explicit path', () => {
    const text = workspacePromptParagraph({
      searchRoot: '/r',
      stonPaths: ['/r/a/.smalltalk.ston', '/r/.smalltalk.ston'],
      pdsJson: null,
      pdsContext: null,
    })!;
    assert.match(text, /\/r\/a\/\.smalltalk\.ston/);
    assert.match(text, /\/r\/\.smalltalk\.ston/);
    assert.match(text, /explicit/);
    assert.doesNotMatch(text, /pds\.json/);
  });
});
