import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';
import type { RunOptions, RunResult } from '../run-command.js';
import { registerSkillsUpdate } from './index.js';
import {
  METEOR_REPO,
  nodeSkillsUpdateFs,
  PDS_REPO,
  PLUGIN_REPO,
  type SkillsUpdateFs,
} from './tool.js';

type Handler = (
  text: string,
  ctx: {
    mode: string;
    hasUI: boolean;
    signal?: AbortSignal;
    ui: {
      notify: (message: string, level: string) => void;
      setWidget: (key: string, content: string[] | undefined) => void;
      confirm: (title: string, message: string) => Promise<boolean>;
    };
  },
) => Promise<void>;

function fakePi() {
  const tools: string[] = [];
  const commands: { name: string; description: string; handler: Handler }[] = [];
  const messages: { content: string; options: unknown }[] = [];
  const pi = {
    registerTool(tool: { name: string }) {
      tools.push(tool.name);
    },
    registerCommand(name: string, command: { description: string; handler: Handler }) {
      commands.push({ name, description: command.description, handler: command.handler });
    },
    sendMessage(message: { content: string }, options?: unknown) {
      messages.push({ content: message.content, options });
    },
  };
  return { pi: pi as unknown as ExtensionAPI, tools, commands, messages };
}

function packageWith(options: { git?: boolean; lock?: boolean }): string {
  const packageRoot = mkdtempSync(join(tmpdir(), 'st-skills-reg-'));
  if (options.git) writeFileSync(join(packageRoot, '.git'), 'gitdir: /nowhere\n');
  if (options.lock) {
    writeFileSync(
      join(packageRoot, 'skills.lock'),
      `${JSON.stringify({
        generatedBy: 'scripts/sync-skills.sh',
        sources: [
          { repository: PLUGIN_REPO, pin: 'v1', skills: [] },
          { repository: PDS_REPO, pin: 'v1', skills: [] },
          { repository: METEOR_REPO, pin: 'v1', skills: [] },
        ],
        skills: [],
      })}\n`,
    );
  }
  return packageRoot;
}

function ghRun(installs: string[][]): (argv: string[], options: RunOptions) => Promise<RunResult> {
  return async (argv) => {
    if (argv[1] === 'skill' && argv[3] === '--help') return { exitCode: 0, stdout: '', stderr: '' };
    if (argv[1] === 'release') {
      const repo = argv[argv.indexOf('--repo') + 1] ?? '';
      const tag = repo === PDS_REPO ? 'v2' : repo === METEOR_REPO ? 'v4' : 'v3';
      return { exitCode: 0, stdout: JSON.stringify({ tagName: tag }), stderr: '' };
    }
    installs.push(argv);
    return { exitCode: 0, stdout: '', stderr: '' };
  };
}

describe('registerSkillsUpdate', () => {
  it('registers the slash command and no LLM tool', () => {
    const { pi, tools, commands } = fakePi();
    registerSkillsUpdate(pi, {
      packageRoot: '/pkg',
      run: async () => ({ exitCode: 0, stdout: '', stderr: '' }),
      fs: nodeSkillsUpdateFs,
    });
    assert.deepEqual(tools, []);
    assert.deepEqual(
      commands.map((command) => command.name),
      ['update-st-skills'],
    );
    assert.match(commands[0]!.description, /\/update-st-skills/);
  });

  it('reports a development checkout in RPC without asking, and ends the ACP turn', async () => {
    const { pi, commands, messages } = fakePi();
    const confirms: string[] = [];
    const packageRoot = packageWith({ git: true });
    registerSkillsUpdate(pi, {
      packageRoot,
      fs: nodeSkillsUpdateFs,
      run: async () => ({ exitCode: 0, stdout: '', stderr: '' }),
    });
    await commands[0]!.handler('', {
      mode: 'rpc',
      hasUI: false,
      ui: {
        notify() {},
        setWidget() {},
        confirm: async (_title, message) => {
          confirms.push(message);
          return false;
        },
      },
    });
    assert.equal(confirms.length, 0);
    assert.match(messages[0]!.content, /npm run sync-skills/);
    assert.deepEqual(messages[0]!.options, { triggerTurn: true });
  });

  it('asks in the UI and installs nothing when the user declines', async () => {
    const { pi, commands, messages } = fakePi();
    const confirms: string[] = [];
    const installs: string[][] = [];
    const packageRoot = packageWith({ lock: true });
    const fs: SkillsUpdateFs = nodeSkillsUpdateFs;
    registerSkillsUpdate(pi, { packageRoot, fs, run: ghRun(installs) });
    await commands[0]!.handler('--force', {
      mode: 'print',
      hasUI: true,
      ui: {
        notify() {},
        setWidget() {},
        confirm: async (_title, message) => {
          confirms.push(message);
          return false;
        },
      },
    });
    assert.equal(confirms.length, 1);
    assert.match(confirms[0]!, /v1 → v3/);
    assert.equal(installs.length, 0);
    assert.match(messages[0]!.content, /not changed/);
    assert.equal(messages[0]!.options, undefined);
  });
});
