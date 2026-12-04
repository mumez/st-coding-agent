export const PDS_COMMAND_USAGE =
  'Usage: /pds <pds args...> [--connect-slot N], for example /pds slot 1 up --connect-slot 1';
export const SMALLTALK_CI_COMMAND_USAGE =
  'Usage: /smalltalkci -s <image name> <absolute .ston path>, for example /smalltalkci -s Pharo64-14 /abs/path/.smalltalk.ston';
const CONNECT_SLOT_FLAG = '--connect-slot';

export type Problem = { problem: string };
export type SplitResult = { tokens: string[] } | Problem;
export type PdsCommandRequest = { args: string[]; connectSlot: number | undefined };
export type SmalltalkCiCommandRequest = { args: string[] };

export function isProblem(value: object): value is Problem {
  return 'problem' in value;
}

/** Split a slash command line like a POSIX shell does for quotes and backslashes, without any expansion. */
export function splitCommandLine(text: string): SplitResult {
  const tokens: string[] = [];
  let current = '';
  let inToken = false;
  let quote: '"' | "'" | null = null;
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index]!;
    if (quote === "'") {
      if (char === "'") quote = null;
      else current += char;
    } else if (
      char === '\\' &&
      index + 1 < text.length &&
      (quote === null || '"\\'.includes(text[index + 1]!))
    ) {
      index += 1;
      current += text[index];
      inToken = true;
    } else if (quote === '"') {
      if (char === '"') quote = null;
      else current += char;
    } else if (char === '"' || char === "'") {
      quote = char;
      inToken = true;
    } else if (/\s/.test(char)) {
      if (inToken) tokens.push(current);
      current = '';
      inToken = false;
    } else {
      current += char;
      inToken = true;
    }
  }
  if (quote !== null) return { problem: `The command line has an unterminated ${quote} quote.` };
  if (inToken) tokens.push(current);
  return { tokens };
}

function tokensOrProblem(text: string, usage: string): SplitResult {
  const split = splitCommandLine(text);
  if (isProblem(split)) return split;
  if (split.tokens.length === 0) return { problem: usage };
  return split;
}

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
  const args = split.tokens.filter((_token, index) => index !== flagIndex && index !== flagIndex + 1);
  return { args, connectSlot: Number(value) };
}

export function smalltalkCiCommandRequest(text: string): SmalltalkCiCommandRequest | Problem {
  const split = tokensOrProblem(text, SMALLTALK_CI_COMMAND_USAGE);
  if (isProblem(split)) return split;
  return { args: split.tokens };
}
