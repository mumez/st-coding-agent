import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import type { ExtensionAPI, ExtensionContext } from '@earendil-works/pi-coding-agent';
import { Type } from 'typebox';
import { type HomeResolution, resolveToolHome } from '../homes.js';
import { registerInstallCommand } from '../install-tools.js';
import { type McpServerEntry, toInteropConfigForPort } from '../mcp.js';
import { toolUpdateProgressSink, withProgress } from '../progress.js';
import { type RunFn, runCommand } from '../run-command.js';
import { isProblem } from '../slash-commands.js';
import { registerToolCommand } from '../tool-command.js';
import { registerUpdateCommand } from '../update-tools.js';
import { PDS_CONTEXT_FILE } from '../workspace.js';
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
import {
  type ContextFs,
  nodeContextFs,
  PDS_CONTEXT_AGENT,
  recordPdsContext,
} from './context-writer.js';
import { PDS_HOME_SPEC } from './home.js';
import { createSlotStatus } from './slot-status.js';
import { runStartupFlow, type StartupAction } from './startup.js';
import {
  INTEROP_SERVER,
  type InteropBinding,
  MAX_SLOT,
  MIN_SLOT,
  type PdsResult,
  type PortOpenFn,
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
   * whether to start it (TUI only), or point smalltalk-interop at its SIS port. Callers need not
   * wait for the returned flow.
   */
  startFromWorkspace(ctx: ExtensionContext, pdsContextPath: string | null): Promise<void>;
  /** System-prompt paragraph for the default slot as of now. Never waits for the flow. */
  promptParagraph(): string | null;
};

function defaultPdsHome(): HomeResolution {
  return resolveToolHome(PDS_HOME_SPEC, process.env, homedir(), existsSync);
}

export type RegisterPdsOptions = {
  mcpServers: Record<string, McpServerEntry>;
  run?: RunFn;
  portOpen?: PortOpenFn;
  pdsHome?: () => HomeResolution;
  /** Reads the startup `pds-context.json` and writes it on every connection. */
  contextFs?: ContextFs;
  now?: () => Date;
};

function withWarning(result: PdsResult, warning: string): PdsResult {
  const [first, ...rest] = result.content;
  const text = `${first?.text ?? ''}\nWarning: ${warning}`;
  return { ...result, content: [{ type: 'text', text }, ...rest] };
}

/** Register the `pds` tool, `/pds`, `/install-pds`, and `/update-pds`. */
export function registerPds(pi: ExtensionAPI, options: RegisterPdsOptions): PdsSession {
  const run = options.run ?? runCommand;
  const pdsHome = options.pdsHome ?? defaultPdsHome;
  const contextFs = options.contextFs ?? nodeContextFs;
  const now = options.now ?? (() => new Date());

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
  /** The startup `pds-context.json`, or the one st created in cwd; every connection writes it. */
  let contextPath: string | null = null;

  /**
   * Write `pds-context.json` for the slot smalltalk-interop now points at and, once the file is
   * written, make that slot the session default. `connected` means st checked the slot is
   * running. Returns a warning (also shown in the TUI) when the file or the git exclude entry
   * could not be written.
   */
  async function recordContext(
    ctx: ExtensionContext,
    target: { slot: number; sisPort: number },
    pdsRoot: string | undefined,
    connected: boolean,
  ): Promise<string | null> {
    const path = contextPath ?? join(ctx.cwd, PDS_CONTEXT_FILE);
    const { written, warning } = await recordPdsContext(
      { path, slot: target.slot, sisPort: target.sisPort, pdsRoot },
      { fs: contextFs, run, now },
    );
    if (written) {
      contextPath = path;
      defaultSlot = target.slot;
      if (connected) {
        const context: PdsContext = { path, ...target, agent: PDS_CONTEXT_AGENT };
        state = { phase: 'settled', decision: { kind: 'running', context } };
      }
    }
    if (warning !== null && ctx.mode === 'tui') ctx.ui.notify(warning, 'warning');
    return warning;
  }

  async function execute(
    params: { args: string[]; connectSlot?: number | undefined },
    signal: AbortSignal | undefined,
    ctx: ExtensionContext,
  ): Promise<PdsResult> {
    const result = await runPds({
      args: params.args,
      connectSlot: params.connectSlot,
      home: pdsHome(),
      run,
      portOpen: options.portOpen ?? portOpen,
      registerInterop,
      signal,
    });
    slotStatus.apply(params.args, result, ctx.ui);
    const { interop, pdsHome: home } = result.details;
    if (interop === null) return result;
    const warning = await recordContext(
      ctx,
      { slot: interop.slot, sisPort: Number(interop.sisPort) },
      home ?? undefined,
      true,
    );
    return warning === null ? result : withWarning(result, warning);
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
        () => execute(params, signal, ctx),
      );
    },
  });

  registerToolCommand(pi, {
    name: 'pds',
    description:
      'Run pharo-dev-spaces directly, without the model: /pds <pds args...> [--connect-slot N]. With a default slot from pds-context.json, /pds up means /pds slot N up --connect-slot N.',
    parse: (text) => pdsCommandRequestWithDefault(text, defaultSlot),
    execute: (request, signal, ctx) => execute(request, signal, ctx),
  });

  registerInstallCommand(pi, PDS_HOME_SPEC);
  registerUpdateCommand(pi, PDS_HOME_SPEC);

  return {
    startFromWorkspace(ctx, pdsContextPath) {
      if (started) return Promise.resolve();
      started = true;
      if (pdsContextPath === null) return Promise.resolve();
      contextPath = pdsContextPath;
      const context = readPdsContext(pdsContextPath, (path) => contextFs.readFile(path));
      const flowDeps = {
        mode: ctx.mode,
        ui: ctx.ui,
        connect: (slot: number, action: StartupAction) =>
          execute({ args: ['slot', String(slot), action], connectSlot: slot }, undefined, ctx),
        pointInteropAt: async (target: PdsContext) => {
          registerInterop({
            server: INTEROP_SERVER,
            sisPort: String(target.sisPort),
            slot: target.slot,
          });
          const home = pdsHome();
          await recordContext(ctx, target, 'problem' in home ? undefined : home.home, false);
        },
      };
      const act = async (decision: StartupDecision) => {
        // A connection made while the slot was being checked already bound interop and wrote
        // the file; the startup flow has nothing left to do and must not undo it.
        if (state?.phase === 'settled') return;
        defaultSlot = defaultSlotOf(decision);
        const acting: PdsContextState = { phase: 'acting', decision };
        state = acting;
        try {
          await runStartupFlow(decision, flowDeps);
        } finally {
          // A connection made meanwhile already replaced the state; keep it.
          if (state === acting) state = { phase: 'settled', decision };
        }
      };
      let flow: Promise<void>;
      if (isProblem(context)) {
        flow = act({ kind: 'ignored', path: pdsContextPath, reason: context.problem });
      } else {
        state = { phase: 'checking', context };
        flow = decideStartupSlot({ context, home: pdsHome(), run })
          .catch(
            (error): StartupDecision => ({
              kind: 'ignored',
              path: pdsContextPath,
              reason: `checking the slot failed: ${(error as Error).message}`,
            }),
          )
          .then(act);
      }
      return flow.catch((error: unknown) => {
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
