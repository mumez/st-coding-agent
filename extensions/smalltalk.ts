import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';
import { Type } from 'typebox';
import {
  appendStSystemPrompt,
  loadMcpServers,
  toInteropConfigForPort,
  toMcpServerConfig,
} from '../src/mcp.js';
import { MAX_SLOT, MIN_SLOT, portOpen, runPds, type InteropBinding } from '../src/pds-tool.js';
import { runCommand } from '../src/run-command.js';
import { pdsCommandRequest } from '../src/slash-commands.js';
import { handleToolCommand } from '../src/tool-command.js';
import { findWorkspaceMarkers, workspacePromptParagraph } from '../src/workspace.js';

const packageRoot = dirname(dirname(fileURLToPath(import.meta.url)));
const mcpPath = join(packageRoot, 'mcp/.mcp.json');

function pdsHomeExists(path: string): boolean {
  return existsSync(join(path, 'pyproject.toml'));
}

const pdsParameters = Type.Object({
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

export default function (pi: ExtensionAPI): void {
  const mcpServers = loadMcpServers(mcpPath);

  for (const [name, entry] of Object.entries(mcpServers)) {
    pi.registerMcpServer(name, toMcpServerConfig(entry, process.env));
  }

  function registerInterop(binding: InteropBinding): void {
    const entry = mcpServers[binding.server];
    if (!entry) throw new Error(`MCP server ${binding.server} is not configured.`);
    pi.registerMcpServer(binding.server, toInteropConfigForPort(entry, process.env, binding.sisPort));
  }

  function executePds(
    params: { args: string[]; connectSlot?: number | undefined },
    signal: AbortSignal | undefined,
  ) {
    return runPds({
      args: params.args,
      connectSlot: params.connectSlot,
      env: { PDS_HOME: process.env.PDS_HOME },
      homeExists: pdsHomeExists,
      run: runCommand,
      portOpen,
      registerInterop,
      signal,
    });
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
      'PDS_HOME must be the absolute path of the pharo-dev-spaces checkout. Do not pass claude, cursor-agent, opencode, agy, or --force.',
      'Call pds with ["slot", N, "reset"], ["build-snapshot"], ["setup-plain"], or ["prepare-dev-base"] only when the user asks for it: reset recreates the slot image and drops its unsaved changes, and the others rebuild shared images.',
      'A pds custom message in the session is a result of the /pds command that the user ran directly. Read it instead of running the same pds command again.',
    ],
    executionMode: 'sequential',
    parameters: pdsParameters,
    async execute(_toolCallId, params, signal) {
      return executePds(params, signal);
    },
  });

  pi.registerCommand('pds', {
    description: 'Run pharo-dev-spaces directly, without the model: /pds <pds args...> [--connect-slot N]',
    handler: (text, ctx) =>
      handleToolCommand(text, {
        name: 'pds',
        parse: pdsCommandRequest,
        execute: executePds,
        sendMessage: (message) => pi.sendMessage(message),
        notify: (message, level) => ctx.ui.notify(message, level),
        hasUI: ctx.hasUI,
        signal: ctx.signal,
      }),
  });

  pi.on('before_agent_start', (event, ctx) => {
    let systemPrompt = appendStSystemPrompt(event.systemPrompt);
    const workspace = workspacePromptParagraph(findWorkspaceMarkers(ctx.cwd));
    if (workspace !== null) systemPrompt = `${systemPrompt}\n\n${workspace}`;
    return { systemPrompt };
  });
}
