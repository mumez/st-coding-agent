import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';
import { Type } from 'typebox';
import { resolveToolHome } from '../homes.js';
import { registerInstallCommand } from '../install-tools.js';
import { toolUpdateProgressSink, withProgress } from '../progress.js';
import { runCommand } from '../run-command.js';
import { loadStSettings, resolveSmalltalkCiImage, stSettingsPath } from '../settings.js';
import { registerToolCommand } from '../tool-command.js';
import { registerUpdateCommand } from '../update-tools.js';
import { findWorkspaceMarkers } from '../workspace.js';
import { SMALLTALK_CI_COMMAND_USAGE, smalltalkCiCommandRequest } from './command.js';
import { SMALLTALK_CI_HOME_SPEC } from './home.js';
import { runSmalltalkCi } from './tool.js';

const parameters = Type.Object({
  args: Type.Optional(
    Type.Array(Type.String({ minLength: 1 }), {
      description:
        'Argv tokens after bin/smalltalkci, one string per token, for example ["-s", "Pharo64-14", "/absolute/path/to/.smalltalk.ston"]. Omit -s to use the configured default image; omit the path to use the single .smalltalk.ston discovered in the workspace.',
    }),
  ),
});

function execute(
  params: { args?: string[] | undefined },
  signal: AbortSignal | undefined,
  cwd: string,
) {
  return runSmalltalkCi({
    args: params.args,
    home: resolveToolHome(SMALLTALK_CI_HOME_SPEC, process.env, homedir(), existsSync),
    defaultImage: resolveSmalltalkCiImage(process.env, loadStSettings(stSettingsPath(homedir()))),
    discoveredStonPaths: findWorkspaceMarkers(cwd).stonPaths,
    fileExists: existsSync,
    run: runCommand,
    signal,
  });
}

/** Register the `smalltalkci` tool, `/smalltalkci`, `/install-smalltalkci`, and `/update-smalltalkci`. */
export function registerSmalltalkCi(pi: ExtensionAPI): void {
  pi.registerTool({
    name: 'smalltalkci',
    label: 'smalltalkci',
    description:
      'Run smalltalkCI on a project .smalltalk.ston. smalltalkCI downloads the image, loads the project, and runs its tests.',
    promptSnippet: 'Run smalltalkCI tests for a project .smalltalk.ston.',
    promptGuidelines: [
      "Use smalltalkci when the user asks to run a project's tests the way CI does, in a fresh image that smalltalkCI downloads and loads from the project .smalltalk.ston. It can take many minutes.",
      'To run tests in the image that smalltalk-interop is connected to, use the smalltalk-interop tools run_class_test or run_package_test instead of smalltalkci.',
      'Pass each smalltalkCI token as its own args string. -s and the .ston path are optional: without -s the configured default image is used, and without a path the single .smalltalk.ston discovered in the workspace is used (several or none require an explicit absolute path).',
      'The image name after -s is a smalltalkCI name such as Pharo64-14, not a pds slot. Do not pass --headful.',
      'smalltalkCI is found through SMALLTALK_CI_HOME or ~/.st/smalltalkCI. If the tool reports that it was not found, tell the user to run /install-smalltalkci; do not clone it yourself.',
      'A smalltalkci custom message in the session is a result of the /smalltalkci command that the user ran directly. Read it instead of running the same smalltalkci command again.',
    ],
    executionMode: 'sequential',
    parameters,
    async execute(_toolCallId, params, signal, onUpdate, ctx) {
      const label = ['smalltalkci', ...(params.args ?? [])].join(' ');
      return withProgress(toolUpdateProgressSink(ctx, onUpdate), label, () =>
        execute(params, signal, ctx.cwd),
      );
    },
  });

  registerToolCommand(pi, {
    name: 'smalltalkci',
    description: `Run smalltalkCI directly, without the model. ${SMALLTALK_CI_COMMAND_USAGE}`,
    parse: smalltalkCiCommandRequest,
    execute: (request, signal, ctx) => execute(request, signal, ctx.cwd),
  });

  registerInstallCommand(pi, SMALLTALK_CI_HOME_SPEC);
  registerUpdateCommand(pi, SMALLTALK_CI_HOME_SPEC);
}
