import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { defaultToolHome, isToolHome, resolveToolHome, type ToolHomeSpec } from './homes.js';

const spec: ToolHomeSpec = {
  label: 'pharo-dev-spaces',
  envVar: 'PDS_HOME',
  dirName: 'pharo-dev-spaces',
  marker: 'pyproject.toml',
  repoUrl: 'https://github.com/mumez/pharo-dev-spaces.git',
  installCommand: 'install-pds',
  updateCommand: 'update-pds',
};

const userHome = '/home/u';
const stHome = '/home/u/.st/pharo-dev-spaces';

function existsIn(...paths: string[]) {
  const set = new Set(paths);
  return (path: string) => set.has(path);
}

describe('defaultToolHome / isToolHome', () => {
  it('puts the default home under ~/.st', () => {
    assert.equal(defaultToolHome(spec, userHome), stHome);
  });

  it('needs an absolute path that contains the marker', () => {
    const exists = existsIn('/opt/pds/pyproject.toml', 'pds/pyproject.toml');
    assert.equal(isToolHome('/opt/pds', spec, exists), true);
    assert.equal(isToolHome('pds', spec, exists), false);
    assert.equal(isToolHome('/opt/other', spec, exists), false);
  });
});

describe('resolveToolHome', () => {
  it('prefers a valid env home over ~/.st', () => {
    const exists = existsIn('/opt/pds/pyproject.toml', `${stHome}/pyproject.toml`);
    assert.deepEqual(resolveToolHome(spec, { PDS_HOME: '/opt/pds' }, userHome, exists), {
      home: '/opt/pds',
      source: 'env',
    });
  });

  it('falls back to ~/.st when env is unset', () => {
    const exists = existsIn(`${stHome}/pyproject.toml`);
    assert.deepEqual(resolveToolHome(spec, {}, userHome, exists), {
      home: stHome,
      source: 'default',
    });
  });

  it('falls back to ~/.st when env is invalid', () => {
    const exists = existsIn(`${stHome}/pyproject.toml`);
    for (const value of ['', 'relative', '/opt/missing']) {
      assert.deepEqual(resolveToolHome(spec, { PDS_HOME: value }, userHome, exists), {
        home: stHome,
        source: 'default',
      });
    }
  });

  it('suggests the install command when nothing is valid', () => {
    const result = resolveToolHome(spec, {}, userHome, existsIn());
    assert.ok('problem' in result);
    assert.match(result.problem, /pharo-dev-spaces was not found/);
    assert.match(result.problem, /PDS_HOME is not set/);
    assert.match(result.problem, /\/home\/u\/\.st\/pharo-dev-spaces/);
    assert.match(result.problem, /Run \/install-pds/);
  });

  it('names an invalid env value in the problem', () => {
    const result = resolveToolHome(spec, { PDS_HOME: '/opt/missing' }, userHome, existsIn());
    assert.ok('problem' in result);
    assert.match(
      result.problem,
      /PDS_HOME=\/opt\/missing is not an absolute path to a checkout with pyproject\.toml/,
    );
  });
});
