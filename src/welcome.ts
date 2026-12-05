export const ST_URL = 'https://github.com/mumez/st-coding-agent';

export type WelcomeStyle = {
  accent: (text: string) => string;
  muted: (text: string) => string;
  dim: (text: string) => string;
};

/** Split a banner file into lines, trimming blank lines at both ends. Null when nothing is left. */
export function parseBanner(raw: string): string[] | null {
  const lines = raw.split('\n').map((line) => line.replace(/\r$/, ''));
  while (lines.length > 0 && lines[0]!.trim() === '') lines.shift();
  while (lines.length > 0 && lines[lines.length - 1]!.trim() === '') lines.pop();
  return lines.length > 0 ? lines : null;
}

/** Lines of the st header shown above the chat in the interactive TUI. */
export function welcomeLines(input: {
  banner: readonly string[];
  stVersion: string;
  piVersion: string;
  url: string;
  style: WelcomeStyle;
}): string[] {
  const { style } = input;
  return [
    '',
    ...input.banner.map((line) => style.accent(line)),
    '',
    `${style.muted(` st v${input.stVersion} · Smalltalk coding agent`)}${style.dim(` · Pi v${input.piVersion}`)}`,
    style.dim(` ${input.url}`),
    style.dim(' /pds · /smalltalkci · /install-pds · /install-smalltalkci · / for all commands'),
    '',
  ];
}
