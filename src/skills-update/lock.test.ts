import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { readSkillPins } from '../test-support/skill-pins.js';
import {
  buildSkillsLock,
  formatSkillsLock,
  METEOR_REPO,
  PDS_REPO,
  PLUGIN_REPO,
  type SkillsLockReader,
  skillSource,
} from './lock.js';

const packageRoot = dirname(dirname(dirname(fileURLToPath(import.meta.url))));

const nodeReader: SkillsLockReader = {
  readText: (path) => readFileSync(path, 'utf8'),
  listSkillDirs: (skillsDir) =>
    readdirSync(skillsDir)
      .filter((name) => !name.startsWith('.') && existsSync(join(skillsDir, name, 'SKILL.md')))
      .sort(),
};

describe('buildSkillsLock', () => {
  it('reproduces skills.lock from the shipped skills directory', () => {
    const lock = buildSkillsLock({
      skillsDir: join(packageRoot, 'skills'),
      sources: readSkillPins(packageRoot),
      read: nodeReader,
    });
    const expected = readFileSync(join(packageRoot, 'skills.lock'), 'utf8');
    assert.equal(formatSkillsLock(lock), expected);
  });

  it('uses the given pins and the directory name when frontmatter omits a name', () => {
    const files = new Map<string, string>([
      [
        'skills/zeta/SKILL.md',
        `---
name: from-frontmatter
github-repo: https://github.com/mumez/smalltalk-dev-plugin
github-pinned: v0.0.1
github-ref: refs/tags/v0.0.1
github-tree-sha: abc
github-path: skills/zeta
---
body
`,
      ],
      [
        'skills/alpha/SKILL.md',
        `---
github-repo: https://github.com/mumez/pharo-dev-spaces
---
`,
      ],
      [
        'skills/meteor-scope/SKILL.md',
        `---
github-repo: https://github.com/mumez/MeteorScope
---
`,
      ],
    ]);
    const lock = buildSkillsLock({
      skillsDir: 'skills',
      sources: [
        { repo: PLUGIN_REPO, pin: 'v9.9.9' },
        { repo: PDS_REPO, pin: 'v8.8.8' },
        { repo: METEOR_REPO, pin: 'v7.7.7' },
      ],
      read: {
        readText: (path) => files.get(path) ?? '',
        listSkillDirs: () => ['zeta', 'alpha', 'meteor-scope'],
      },
    });
    assert.deepEqual(lock.sources, [
      { repository: 'mumez/smalltalk-dev-plugin', pin: 'v9.9.9', skills: ['from-frontmatter'] },
      { repository: 'mumez/pharo-dev-spaces', pin: 'v8.8.8', skills: ['alpha'] },
      { repository: 'mumez/MeteorScope', pin: 'v7.7.7', skills: ['meteor-scope'] },
    ]);
    assert.deepEqual(
      lock.skills.map((skill) => skill.name),
      ['alpha', 'meteor-scope', 'from-frontmatter'],
    );
    assert.equal(lock.skills[0]?.path, 'skills/alpha');
    assert.equal(lock.skills[0]?.['github-pinned'], null);
    assert.equal(lock.skills[2]?.['github-pinned'], 'v0.0.1');
  });

  it('rejects an unknown skill source instead of treating it as pharo-dev-spaces', () => {
    assert.throws(() => skillSource('mumez/unknown'), /Unknown skill source: mumez\/unknown/);
  });
});
