import type { PdsContext, StartupDecision } from './context.js';
import type { PdsResult } from './tool.js';

/** What the startup flow runs on the default slot before connecting to it. */
export type StartupAction = 'status' | 'up' | 'gui';

const START_CHOICES = ['up', 'gui', 'no'] as const;

export type StartupFlowDeps = {
  mode: string;
  ui: {
    select(title: string, options: string[]): Promise<string | undefined>;
    notify(message: string, level?: 'info' | 'warning' | 'error'): void;
  };
  /** Run `pds slot N <action>` with connectSlot N. */
  connect(slot: number, action: StartupAction): Promise<PdsResult>;
  /** Re-register smalltalk-interop on the context's SIS port without checking it. */
  pointInteropAt(context: PdsContext): void | Promise<void>;
};

function lastLine(result: PdsResult): string {
  const text = result.content[0]?.text.trim() ?? '';
  return text.split('\n').at(-1) ?? '';
}

/**
 * Act on the slot named by `pds-context.json`: connect to a running slot, ask whether to start
 * a stopped one (TUI only), or just point smalltalk-interop at its SIS port.
 * UI calls happen only in the interactive TUI.
 */
export async function runStartupFlow(
  decision: StartupDecision,
  deps: StartupFlowDeps,
): Promise<void> {
  const tui = deps.mode === 'tui';
  const notify = (message: string, level: 'info' | 'warning') => {
    if (tui) deps.ui.notify(message, level);
  };

  async function connect(context: PdsContext, action: StartupAction): Promise<void> {
    const result = await deps.connect(context.slot, action);
    if (result.details.interop) {
      notify(`Connected smalltalk-interop to pds slot ${context.slot} (${context.path}).`, 'info');
      return;
    }
    await deps.pointInteropAt(context);
    notify(
      `Could not connect to pds slot ${context.slot}: ${lastLine(result)} smalltalk-interop points at SIS port ${context.sisPort}.`,
      'warning',
    );
  }

  switch (decision.kind) {
    case 'ignored':
      notify(`Ignored ${decision.path}: ${decision.reason}.`, 'warning');
      return;
    case 'no-pds':
      await deps.pointInteropAt(decision.context);
      notify(
        `${decision.context.path} names pds slot ${decision.context.slot}; smalltalk-interop points at SIS port ${decision.context.sisPort}. Run /install-pds to start and check slots from st.`,
        'info',
      );
      return;
    case 'running':
      await connect(decision.context, 'status');
      return;
    case 'stopped': {
      const { context } = decision;
      if (!tui) {
        await deps.pointInteropAt(context);
        return;
      }
      if (!decision.hasImage) {
        await deps.pointInteropAt(context);
        notify(
          `pds slot ${context.slot} (${context.path}) has no image. Create it with /pds reset, then /pds up.`,
          'warning',
        );
        return;
      }
      const choice = await deps.ui.select(
        `Found pds slot ${context.slot} in ${context.path}. Start Pharo for slot ${context.slot}?`,
        [...START_CHOICES],
      );
      if (choice === 'up' || choice === 'gui') {
        await connect(context, choice);
        return;
      }
      await deps.pointInteropAt(context);
      return;
    }
  }
}
