import { isProblem, type Problem } from './slash-commands.js';

export type ToolCommandResult = {
  content: { type: string; text?: string }[];
  details: unknown;
};

export type ToolCommandMessage = {
  customType: string;
  content: string;
  display: true;
  details: unknown;
};

export type ToolCommandDeps<TRequest extends object> = {
  name: string;
  parse: (text: string) => TRequest | Problem;
  execute: (request: TRequest, signal: AbortSignal | undefined) => Promise<ToolCommandResult>;
  sendMessage: (message: ToolCommandMessage) => void;
  notify?: (message: string, level: 'error') => void;
  hasUI: boolean;
  signal?: AbortSignal;
};

function firstText(result: ToolCommandResult): string {
  const part = result.content.find((item) => item.type === 'text');
  return part?.text ?? '';
}

/**
 * Run a slash command's tool directly, without the model, and add the result to the session.
 * A parse problem is shown as a UI notification when a UI exists; otherwise it becomes the message.
 */
export async function handleToolCommand<TRequest extends object>(
  text: string,
  deps: ToolCommandDeps<TRequest>,
): Promise<void> {
  const request = deps.parse(text);
  if (isProblem(request)) {
    if (deps.hasUI && deps.notify) {
      deps.notify(request.problem, 'error');
      return;
    }
    deps.sendMessage({
      customType: deps.name,
      content: request.problem,
      display: true,
      details: { problem: request.problem },
    });
    return;
  }
  const result = await deps.execute(request, deps.signal);
  deps.sendMessage({
    customType: deps.name,
    content: firstText(result),
    display: true,
    details: result.details,
  });
}
