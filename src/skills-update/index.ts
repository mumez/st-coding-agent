import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';
import { runCommand, type RunFn } from '../run-command.js';
import { registerToolCommand } from '../tool-command.js';
import { updateStSkillsRequest } from './command.js';
import { nodeSkillsUpdateFs, updateStSkills, type SkillsUpdateFs } from './tool.js';

/** Register `/update-st-skills`. There is no LLM tool: the user runs the command. */
export function registerSkillsUpdate(
  pi: ExtensionAPI,
  options: { packageRoot: string; run?: RunFn; fs?: SkillsUpdateFs },
): void {
  const run = options.run ?? runCommand;
  const fs = options.fs ?? nodeSkillsUpdateFs;
  registerToolCommand(pi, {
    name: 'update-st-skills',
    description: 'Update bundled skills to the latest release tags: /update-st-skills [--force]',
    parse: updateStSkillsRequest,
    execute: (request, signal, ctx) =>
      updateStSkills({
        packageRoot: options.packageRoot,
        force: request.force,
        run,
        fs,
        signal,
        ...(ctx.hasUI
          ? { confirm: (title: string, message: string) => ctx.ui.confirm(title, message) }
          : {}),
      }),
  });
}
