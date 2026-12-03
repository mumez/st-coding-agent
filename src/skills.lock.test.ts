import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

const packageRoot = dirname(dirname(fileURLToPath(import.meta.url)));

type SkillsLock = {
  sources: Array<{ repository: string; pin: string; skills: string[] }>;
  skills: Array<{ name: string; path: string; 'github-pinned'?: string }>;
};

describe('skills.lock', () => {
  const lock = JSON.parse(
    readFileSync(join(packageRoot, 'skills.lock'), 'utf8'),
  ) as SkillsLock;

  it('pins smalltalk-dev-plugin and pharo-dev-spaces by tag', () => {
    assert.deepEqual(
      lock.sources.map((source) => [source.repository, source.pin]),
      [
        ['mumez/smalltalk-dev-plugin', 'v2.4.1'],
        ['mumez/pharo-dev-spaces', 'v1.3.1'],
      ],
    );
  });

  it('lists fifteen skill directories that each contain SKILL.md', () => {
    assert.equal(lock.skills.length, 15);
    for (const skill of lock.skills) {
      const skillMd = join(packageRoot, skill.path, 'SKILL.md');
      assert.ok(existsSync(skillMd), `missing ${skillMd}`);
    }
  });

  it('includes st-buddy and pharo-dev-spaces', () => {
    const names = new Set(lock.skills.map((skill) => skill.name));
    assert.ok(names.has('st-buddy'));
    assert.ok(names.has('pharo-dev-spaces'));
  });
});
