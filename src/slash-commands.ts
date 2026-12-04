export type Problem = { problem: string };
export type SplitResult = { tokens: string[] } | Problem;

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

/** Split text; an empty line becomes `usage` as a problem. */
export function tokensOrProblem(text: string, usage: string): SplitResult {
  const split = splitCommandLine(text);
  if (isProblem(split)) return split;
  if (split.tokens.length === 0) return { problem: usage };
  return split;
}

