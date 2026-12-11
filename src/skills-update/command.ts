import { isProblem, type Problem, splitCommandLine } from '../slash-commands.js';

export const UPDATE_ST_SKILLS_USAGE = 'Usage: /update-st-skills [--force]';

export type UpdateStSkillsRequest = { force: boolean };

/** Parse `/update-st-skills [--force]`. An empty line updates without forcing. */
export function updateStSkillsRequest(text: string): UpdateStSkillsRequest | Problem {
  const split = splitCommandLine(text);
  if (isProblem(split)) return split;
  if (split.tokens.length === 0) return { force: false };
  if (split.tokens.length === 1 && split.tokens[0] === '--force') return { force: true };
  if (split.tokens.every((token) => token === '--force')) {
    return {
      problem: `Unexpected arguments: ${split.tokens.join(' ')}. ${UPDATE_ST_SKILLS_USAGE}`,
    };
  }
  const unknown = split.tokens.find((token) => token !== '--force') ?? split.tokens[0];
  return { problem: `Unknown argument: ${unknown}. ${UPDATE_ST_SKILLS_USAGE}` };
}
