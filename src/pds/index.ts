import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import type { ExtensionAPI, ExtensionContext } from '@earendil-works/pi-coding-agent';
import { Type } from 'typebox';
import { resolveToolHome } from '../homes.js';
import { registerInstallCommand } from '../install-tools.js';
import { type McpServerEntry, toInteropConfigForPort } from '../mcp.js';
import { toolUpdateProgressSink, withProgress } from '../progress.js';
import { runCommand } from '../run-command.js';
import { isProblem } from '../slash-commands.js';
import { registerToolCommand } from '../tool-command.js';
import { pdsCommandRequestWithDefault } from './command.js';
import {
  decideStartupSlot,
  defaultSlotOf,
  type PdsContext,
  type PdsContextState,
  pdsContextPromptParagraph,
  readPdsContext,
  type StartupDecision,
} from './context.js';
import { PDS_HOME_SPEC } from './home.js';
import { createSlotStatus, type StatusUI } from './slot-status.js';
import { runStartupFlow, type StartupAction } from './startup.js';
import {
  INTEROP_SERVER,
  type InteropBinding,
  MAX_SLOT,
  MIN_SLOT,
  portOpen,
  runPds,
} from './tool.js';

const parameters = Type.Object({
  args: Type.Array(Type.String({ minLength: 1 }), {
    minItems: 1,
    description: 'Argv tokens after pds. One string per token, for example ["slot", "1", "up"].',
  }),
  connectSlot: Type.Optional(
    Type.Integer({
      minimum: MIN_SLOT,
      maximum: MAX_SLOT,
      description:
        'After the command exits 0, wait until this slot SIS port accepts a connection, then point smalltalk-interop at it.',
    }),
  ),
});

/**
 * The session's `pds-context.json` handling, driven by the extension's session hooks.
 *
 * State lives in the {@link registerPds} closure. That is one session per closure: Pi builds new
 * session services, and so reloads this extension, for every `/new`, `/resume`, `/fork`, and
 * `/reload`.
 */
export type PdsSession = {
  /**
   * Start the `pds-context.json` flow once per load: check the slot, then connect to it, ask
   * whether to start it (TUI only), or point smalltalk-interop at its SIS port. Does not wait.
   */
  startFromWorkspace(ctx: ExtensionContext, pdsContextPath: string | null): void;
  /** System-prompt paragraph for the default slot as of now. Never waits for the flow. */
  promptParagraph(): string | null;
};

function pdsHome() {
  return resolveToolHome(PDS_HOME_SPEC, process.env, homedir(), existsSync);
}

/** Register the `pds` tool, `/pds`, and `/install-pds`. */
export function registerPds(
  pi: ExtensionAPI,
  options: { mcpServers: Record<string, McpServerEntry> },
): PdsSession {
  function registerInterop(binding: InteropBinding): void {
    const entry = options.mcpServers[binding.server];
    if (!entry) throw new Error(`MCP server ${binding.server} is not configured.`);
    pi.registerMcpServer(
      binding.server,
      toInteropConfigForPort(entry, process.env, binding.sisPort),
    );
  }

  const slotStatus = createSlotStatus();
  let defaultSlot: number | undefined;
  let started = false;
  let state: PdsContextState | undefined;

  async function execute(
    params: { args: string[]; connectSlot?: number | undefined },
    signal: AbortSignal | undefined,
    ui: StatusUI,
  ) {
    const result = await runPds({
      args: params.args,
      connectSlot: params.connectSlot,
      home: pdsHome(),
      run: runCommand,
      portOpen,
      registerInterop,
      signal,
    });
    slotStatus.apply(params.args, result, ui);
    return result;
  }

  pi.registerTool({
    name: 'pds',
    label: 'pds',
    description:
      'Run pharo-dev-spaces through uv. connectSlot waits until that slot SIS port accepts a connection, then retargets smalltalk-interop.',
    promptSnippet: 'Run pharo-dev-spaces via uv, and retarget smalltalk-interop with connectSlot.',
    promptGuidelines: [
      'Use pds when the user asks about pharo-dev-spaces slots, snapshots, the base image, or st-projects.json, for example "which slots are running?" or "start slot 2".',
      'Pass each pds token as its own args string, such as ["slot", "1", "up"]. To find a slot that is not running, call pds with ["list-slots"], which prints JSON.',
      `Set connectSlot to an integer from ${MIN_SLOT} through ${MAX_SLOT} before an interop tool call such as eval. The tool waits until that slot SIS port accepts a connection, then retargets smalltalk-interop.`,
      'pharo-dev-spaces is found through PDS_HOME or ~/.st/pharo-dev-spaces. If the tool reports that it was not found, tell the user to run /install-pds; do not clone it yourself. Do not pass claude, cursor-agent, opencode, agy, or --force.',
      'Call pds with ["slot", N, "reset"], ["build-snapshot"], ["setup-plain"], or ["prepare-dev-base"] only when the user asks for it: reset recreates the slot image and drops its unsaved changes, and the others rebuild shared images.',
      'A pds custom message in the session is a result of the /pds command that the user ran directly. Read it instead of running the same pds command again.',
    ],
    executionMode: 'sequential',
    parameters,
    async execute(_toolCallId, params, signal, onUpdate, ctx) {
      return withProgress(
        toolUpdateProgressSink(ctx, onUpdate),
        `pds ${params.args.join(' ')}`,
        () => execute(params, signal, ctx.ui),
      );
    },
  });

  registerToolCommand(pi, {
    name: 'pds',
    description:
      'Run pharo-dev-spaces directly, without the model: /pds <pds args...> [--connect-slot N]. With a default slot from pds-context.json, /pds up means /pds slot N up --connect-slot N.',
    parse: (text) => pdsCommandRequestWithDefault(text, defaultSlot),
    execute: (request, signal, ctx) => execute(request, signal, ctx.ui),
  });

  registerInstallCommand(pi, PDS_HOME_SPEC);

  return {
    startFromWorkspace(ctx, pdsContextPath) {
      if (started) return;
      started = true;
      if (pdsContextPath === null) return;
      const context = readPdsContext(pdsContextPath, (path) => readFileSync(path, 'utf8'));
      const flowDeps = {
        mode: ctx.mode,
        ui: ctx.ui,
        connect: (slot: number, action: StartupAction) =>
          execute({ args: ['slot', String(slot), action], connectSlot: slot }, undefined, ctx.ui),
        pointInteropAt: (target: PdsContext) =>
          registerInterop({
            server: INTEROP_SERVER,
            sisPort: String(target.sisPort),
            slot: target.slot,
          }),
      };
      const act = async (decision: StartupDecision) => {
        defaultSlot = defaultSlotOf(decision);
        state = { phase: 'acting', decision };
        try {
          await runStartupFlow(decision, flowDeps);
        } finally {
          state = { phase: 'settled', decision };
        }
      };
      let flow: Promise<void>;
      if (isProblem(context)) {
        flow = act({ kind: 'ignored', path: pdsContextPath, reason: context.problem });
      } else {
        state = { phase: 'checking', context };
        flow = decideStartupSlot({ context, home: pdsHome(), run: runCommand })
          .catch(
            (error): StartupDecision => ({
              kind: 'ignored',
              path: pdsContextPath,
              reason: `checking the slot failed: ${(error as Error).message}`,
            }),
          )
          .then(act);
      }
      void flow.catch((error: unknown) => {
        if (ctx.mode === 'tui') {
          ctx.ui.notify(`pds-context.json: ${(error as Error).message}`, 'error');
        }
      });
    },
    promptParagraph() {
      return state === undefined ? null : pdsContextPromptParagraph(state, slotStatus.current());
    },
  };
}
