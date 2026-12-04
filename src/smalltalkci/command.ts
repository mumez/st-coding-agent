import { isProblem, splitCommandLine, type Problem } from '../slash-commands.js';

export const SMALLTALK_CI_COMMAND_USAGE =
  'Usage: /smalltalkci [-s <image name>] [<absolute .ston path>], for example /smalltalkci -s Pharo64-14 /abs/path/.smalltalk.ston';

export type SmalltalkCiCommandRequest = { args: string[] };

/** An empty line is allowed: the image and the discovered `.ston` path fill in the defaults. */
export function smalltalkCiCommandRequest(text: string): SmalltalkCiCommandRequest | Problem {
  const split = splitCommandLine(text);
  if (isProblem(split)) return split;
  return { args: split.tokens };
}
