/** Shows `text` while a task runs; `undefined` clears it. */
export type ProgressSink = (text: string | undefined) => void;

export type ProgressTimers = {
  now: () => number;
  setInterval: (fn: () => void, ms: number) => unknown;
  clearInterval: (handle: unknown) => void;
};

export const PROGRESS_INTERVAL_MS = 500;

export const nodeProgressTimers: ProgressTimers = {
  now: () => Date.now(),
  setInterval: (fn, ms) => {
    const handle = setInterval(fn, ms);
    handle.unref();
    return handle;
  },
  clearInterval: (handle) => clearInterval(handle as NodeJS.Timeout),
};

export function formatElapsed(ms: number): string {
  const seconds = Math.floor(ms / 1000);
  if (seconds < 60) return `${seconds}s`;
  return `${Math.floor(seconds / 60)}m${String(seconds % 60).padStart(2, '0')}s`;
}

/** `label` + 1–3 dots (padded to a fixed width so the time does not jump) + elapsed time. */
export function progressText(label: string, frame: number, elapsedMs: number): string {
  const dots = '.'.repeat((frame % 3) + 1).padEnd(3);
  return `${label}${dots} ${formatElapsed(elapsedMs)}`;
}

/**
 * Run `task`, showing an animated progress line through `sink` from the first tick on
 * (so quick runs do not flicker), and clear it however the task ends.
 */
export async function withProgress<T>(
  sink: ProgressSink | undefined,
  label: string,
  task: () => Promise<T>,
  timers: ProgressTimers = nodeProgressTimers,
): Promise<T> {
  if (!sink) return task();
  const started = timers.now();
  let frame = 0;
  let shown = false;
  const handle = timers.setInterval(() => {
    shown = true;
    sink(progressText(label, frame++, timers.now() - started));
  }, PROGRESS_INTERVAL_MS);
  try {
    return await task();
  } finally {
    timers.clearInterval(handle);
    if (shown) sink(undefined);
  }
}

/** Widget key for the progress line shown above the editor. */
export const PROGRESS_WIDGET_KEY = 'st-progress';

type ProgressContext = {
  mode: string;
  ui: { setWidget(key: string, content: string[] | undefined): void };
};

/** A sink that draws one line above the editor, or none outside the interactive TUI. */
export function widgetProgressSink(ctx: ProgressContext): ProgressSink | undefined {
  if (ctx.mode !== 'tui') return undefined;
  return (text) => ctx.ui.setWidget(PROGRESS_WIDGET_KEY, text === undefined ? undefined : [text]);
}

/** A sink that streams the progress line as a partial tool result, only in the interactive TUI. */
export function toolUpdateProgressSink(
  ctx: { mode: string },
  onUpdate:
    | ((partial: { content: { type: 'text'; text: string }[]; details: undefined }) => void)
    | undefined,
): ProgressSink | undefined {
  if (ctx.mode !== 'tui' || !onUpdate) return undefined;
  return (text) => {
    if (text !== undefined) onUpdate({ content: [{ type: 'text', text }], details: undefined });
  };
}
