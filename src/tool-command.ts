import type { ExtensionAPI, ExtensionContext } from '@earendil-works/pi-coding-agent';
import { widgetProgressSink, withProgress, type ProgressSink, type ProgressTimers } from './progress.js';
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
  /** Shows an animated line while the tool runs. Absent outside the interactive TUI. */
  progress?: ProgressSink | undefined;
  timers?: ProgressTimers;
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
  const label = `/${deps.name} ${text.trim()}`.trimEnd();
  const result = await withProgress(
    deps.progress,
    label,
    () => deps.execute(request, deps.signal),
    deps.timers,
  );
  deps.sendMessage({
    customType: deps.name,
    content: firstText(result),
    display: true,
    details: result.details,
  });
}

/**
 * Register `/name` so it parses its arguments, runs the tool without the model,
 * and adds the result to the session as a `name` custom message.
 */
export function registerToolCommand<TRequest extends object>(
  pi: ExtensionAPI,
  options: {
    name: string;
    description: string;
    parse: (text: string) => TRequest | Problem;
    execute: (
      request: TRequest,
      signal: AbortSignal | undefined,
      ctx: ExtensionContext,
    ) => Promise<ToolCommandResult>;
  },
): void {
  pi.registerCommand(options.name, {
    description: options.description,
    handler: (text, ctx) =>
      handleToolCommand(text, {
        name: options.name,
        parse: options.parse,
        execute: (request, signal) => options.execute(request, signal, ctx),
        sendMessage: (message) => pi.sendMessage(message),
        notify: (message, level) => ctx.ui.notify(message, level),
        hasUI: ctx.hasUI,
        signal: ctx.signal,
        progress: widgetProgressSink(ctx),
      }),
  });
}
