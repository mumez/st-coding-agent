import { isProblem, type Problem, tokensOrProblem } from '../slash-commands.js';
import { expandDefaultSlot } from './context.js';

export const PDS_COMMAND_USAGE =
  'Usage: /pds <pds args...> [--connect-slot N], for example /pds slot 1 up --connect-slot 1';
const CONNECT_SLOT_FLAG = '--connect-slot';

export type PdsCommandRequest = { args: string[]; connectSlot: number | undefined };

export function pdsCommandRequest(text: string): PdsCommandRequest | Problem {
  const split = tokensOrProblem(text, PDS_COMMAND_USAGE);
  if (isProblem(split)) return split;
  const flagIndexes = split.tokens.flatMap((token, index) =>
    token === CONNECT_SLOT_FLAG ? [index] : [],
  );
  if (flagIndexes.length === 0) return { args: split.tokens, connectSlot: undefined };
  const flagIndex = flagIndexes[0]!;
  const value = split.tokens[flagIndex + 1];
  if (flagIndexes.length > 1 || value === undefined || !/^\d+$/.test(value)) {
    return {
      problem: `${CONNECT_SLOT_FLAG} must appear once, followed by a slot number. ${PDS_COMMAND_USAGE}`,
    };
  }
  const args = split.tokens.filter(
    (_token, index) => index !== flagIndex && index !== flagIndex + 1,
  );
  return { args, connectSlot: Number(value) };
}

/** {@link pdsCommandRequest}, then expand `/pds up` and friends with the session's default slot. */
export function pdsCommandRequestWithDefault(
  text: string,
  defaultSlot: number | undefined,
): PdsCommandRequest | Problem {
  const request = pdsCommandRequest(text);
  return isProblem(request) ? request : expandDefaultSlot(request, defaultSlot);
}
