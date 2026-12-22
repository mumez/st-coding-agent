import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { METEOR_REPO, PDS_REPO, PLUGIN_REPO } from './skills-update/lock.js';
import { readSkillPins } from './test-support/skill-pins.js';

const packageRoot = dirname(dirname(fileURLToPath(import.meta.url)));

type SkillsLock = {
  sources: Array<{ repository: string; pin: string; skills: string[] }>;
  skills: Array<{ name: string; path: string; 'github-repo'?: string; 'github-pinned'?: string }>;
};

describe('skills.lock', () => {
  const lock = JSON.parse(readFileSync(join(packageRoot, 'skills.lock'), 'utf8')) as SkillsLock;

  it('lists smalltalk-dev-plugin, pharo-dev-spaces, and MeteorScope with the tag pins of skill-pins.env', () => {
    const { pluginPin, pdsPin, meteorPin } = readSkillPins(packageRoot);
    const pins = new Map([
      [PLUGIN_REPO, pluginPin],
      [PDS_REPO, pdsPin],
      [METEOR_REPO, meteorPin],
    ]);
    assert.deepEqual(
      lock.sources.map((source) => source.repository),
      [PLUGIN_REPO, PDS_REPO, METEOR_REPO],
    );
    for (const source of lock.sources) {
      assert.match(source.pin, /^v\d+\.\d+\.\d+$/, `${source.repository} is not pinned by tag`);
      assert.equal(
        source.pin,
        pins.get(source.repository),
        `${source.repository} pin differs from skill-pins.env`,
      );
    }
  });

  it('pins every skill at its source tag', () => {
    for (const source of lock.sources) {
      const skills = lock.skills.filter(
        (skill) => skill['github-repo'] === `https://github.com/${source.repository}`,
      );
      assert.deepEqual(skills.map((skill) => skill.name).sort(), [...source.skills].sort());
      for (const skill of skills) {
        assert.equal(
          skill['github-pinned'],
          source.pin,
          `${skill.name} is not pinned at ${source.pin}`,
        );
      }
    }
  });

  it('points every skill at a directory that contains SKILL.md', () => {
    assert.ok(lock.skills.length > 0);
    for (const skill of lock.skills) {
      const skillMd = join(packageRoot, skill.path, 'SKILL.md');
      assert.ok(existsSync(skillMd), `missing ${skillMd}`);
    }
  });

  it('includes st-buddy, pharo-dev-spaces, and meteor-scope', () => {
    const names = new Set(lock.skills.map((skill) => skill.name));
    assert.ok(names.has('st-buddy'));
    assert.ok(names.has('pharo-dev-spaces'));
    assert.ok(names.has('meteor-scope'));
  });
});
