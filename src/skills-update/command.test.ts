import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { Problem } from '../slash-commands.js';
import { UPDATE_ST_SKILLS_USAGE, updateStSkillsRequest } from './command.js';

function problemOf(value: object): string {
  assert.ok('problem' in value, `expected a problem, got ${JSON.stringify(value)}`);
  return (value as Problem).problem;
}

describe('updateStSkillsRequest', () => {
  it('treats an empty line as an update without --force', () => {
    assert.deepEqual(updateStSkillsRequest('   '), { force: false });
  });

  it('accepts --force', () => {
    assert.deepEqual(updateStSkillsRequest('--force'), { force: true });
  });

  it('rejects unknown arguments', () => {
    assert.match(problemOf(updateStSkillsRequest('--pin v1')), /Unknown argument: --pin/);
    assert.match(problemOf(updateStSkillsRequest('--force --pin v1')), /Unknown argument: --pin/);
    assert.match(problemOf(updateStSkillsRequest('-f')), /Unknown argument: -f/);
    assert.ok(problemOf(updateStSkillsRequest('--force extra')).includes(UPDATE_ST_SKILLS_USAGE));
  });

  it('names a repeated --force as unexpected arguments', () => {
    const problem = problemOf(updateStSkillsRequest('--force --force'));
    assert.match(problem, /Unexpected arguments: --force --force/);
    assert.doesNotMatch(problem, /Unknown argument/);
    assert.ok(problem.includes(UPDATE_ST_SKILLS_USAGE));
  });

  it('reports an unterminated quote', () => {
    assert.match(problemOf(updateStSkillsRequest(`--force '`)), /unterminated ' quote/);
  });
});
