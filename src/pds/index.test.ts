import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { ExtensionAPI, ExtensionContext } from '@earendil-works/pi-coding-agent';
import type { HomeResolution } from '../homes.js';
import type { RunResult } from '../run-command.js';
import type { ContextFs } from './context-writer.js';
import { registerPds } from './index.js';
import type { PdsResult } from './tool.js';

type ToolDef = {
  name: string;
  execute: (
    id: string,
    params: { args: string[]; connectSlot?: number },
    signal: AbortSignal | undefined,
    onUpdate: undefined,
    ctx: ExtensionContext,
  ) => Promise<PdsResult>;
};
type CommandDef = { handler: (text: string, ctx: ExtensionContext) => Promise<void> };

const NOW = new Date(2026, 11, 16, 10, 20, 30);
const CWD = '/work/repo';

function enoent(path: string): Error {
  return Object.assign(new Error(`ENOENT: ${path}`), { code: 'ENOENT' });
}

function harness(
  options: {
    files?: Record<string, string>;
    home?: HomeResolution;
    failWrite?: boolean;
    /** Make writing the git exclude file fail (inside a fake repository). */
    failExclude?: boolean;
    /** Slots whose `pds slot N status` reports running. Others are stopped with an image. */
    running?: number[];
    /** Hold the first `pds slot N status` until the returned `release` is called. */
    holdFirstStatus?: boolean;
  } = {},
) {
  const files: Record<string, string> = { ...options.files };
  const runs: string[][] = [];
  const mcp: { name: string; port: string | undefined }[] = [];
  const messages: string[] = [];
  const notes: { message: string; level: string | undefined }[] = [];
  let tool: ToolDef | undefined;
  let command: CommandDef | undefined;
  const pi = {
    registerTool(def: ToolDef) {
      tool = def;
    },
    registerCommand(name: string, def: CommandDef) {
      if (name === 'pds') command = def;
    },
    registerMcpServer(name: string, config: { env?: Record<string, string> }) {
      mcp.push({ name, port: config.env?.SIS_PORT });
    },
    sendMessage(message: { content: string }) {
      messages.push(message.content);
    },
  } as unknown as ExtensionAPI;
  const fs: ContextFs = {
    readFile(path) {
      const text = files[path];
      if (text === undefined) throw enoent(path);
      return text;
    },
    writeFile(path, text) {
      if (options.failWrite) throw new Error('EACCES: permission denied');
      if (options.failExclude && path.endsWith('/info/exclude')) {
        throw new Error('EROFS: read-only file system');
      }
      files[path] = text;
    },
    mkdir() {},
    realpath: (path) => path,
    resolveTarget: (path) => path,
  };
  const running = new Set(options.running ?? [1, 2, 3]);
  let release = () => {};
  let held = options.holdFirstStatus === true;
  const run = async (argv: string[]): Promise<RunResult> => {
    runs.push(argv);
    if (held && argv.at(-1) === 'status') {
      held = false;
      await new Promise<void>((resolve) => {
        release = resolve;
      });
    }
    if (argv[0] === 'git') {
      return options.failExclude
        ? { exitCode: 0, stdout: '.git/info/exclude\n', stderr: '' }
        : { exitCode: 128, stdout: '', stderr: 'not a repo' };
    }
    const pdsArgs = argv.slice(argv.indexOf('pds') + 1);
    if (pdsArgs[0] === 'slot' && pdsArgs[2] === 'status') {
      const slot = Number(pdsArgs[1]);
      const status = { running: running.has(slot), hasImage: true, port: 9090 + slot };
      return { exitCode: 0, stdout: JSON.stringify(status), stderr: '' };
    }
    return { exitCode: 0, stdout: '', stderr: '' };
  };
  const session = registerPds(pi, {
    mcpServers: { 'smalltalk-interop': { command: 'uvx', args: ['smalltalk-interop'] } },
    run,
    portOpen: async () => true,
    pdsHome: () => options.home ?? { home: '/opt/pds', source: 'env' },
    contextFs: fs,
    now: () => NOW,
  });
  function ctx(mode = 'tui'): ExtensionContext {
    return {
      mode,
      cwd: CWD,
      hasUI: mode === 'tui',
      ui: {
        notify(message: string, level?: string) {
          notes.push({ message, level });
        },
        setStatus() {},
        setWidget() {},
        async select() {
          return 'no';
        },
      },
    } as unknown as ExtensionContext;
  }
  return {
    files,
    runs,
    mcp,
    messages,
    notes,
    session,
    ctx,
    release: () => release(),
    callTool(params: { args: string[]; connectSlot?: number }, mode = 'tui') {
      assert.ok(tool);
      return tool.execute('id', params, undefined, undefined, ctx(mode));
    },
    runCommand(text: string, mode = 'tui') {
      assert.ok(command);
      return command.handler(text, ctx(mode));
    },
  };
}

function contextFile(text: string | undefined) {
  assert.ok(text, 'pds-context.json was written');
  return JSON.parse(text);
}

const existing = `${CWD}/pds-context.json`;

describe('registerPds pds-context.json writing', () => {
  it('creates pds-context.json in cwd when the tool connects to a slot', async () => {
    const h = harness();
    const result = await h.callTool({ args: ['slot', '3', 'up'], connectSlot: 3 });
    assert.equal(result.isError, undefined);
    assert.deepEqual(contextFile(h.files[existing]), {
      agent: 'st',
      slot: 'slot3',
      pdsRoot: '/opt/pds',
      sisPort: 9093,
      updatedAt: JSON.parse(h.files[existing]!).updatedAt,
    });
    assert.deepEqual(h.runs.at(-1), ['git', '-C', CWD, 'rev-parse', '--git-path', 'info/exclude']);
  });

  it('switches the default slot and the prompt paragraph after connecting', async () => {
    const h = harness();
    assert.equal(h.session.promptParagraph(), null);
    await h.callTool({ args: ['slot', '3', 'up'], connectSlot: 3 });
    const paragraph = h.session.promptParagraph() ?? '';
    assert.match(paragraph, /From \/work\/repo\/pds-context\.json/);
    assert.match(paragraph, /default pds slot is 3 \(SIS port 9093\)/);
    assert.match(paragraph, /smalltalk-interop is connected to it/);
    await h.runCommand('status');
    assert.deepEqual(h.runs.at(-1)?.slice(-3), ['slot', '3', 'status']);
  });

  it('does not write for a pds command that does not connect', async () => {
    const h = harness();
    await h.callTool({ args: ['list-slots'] });
    assert.deepEqual(h.files, {});
    assert.equal(h.session.promptParagraph(), null);
  });

  it('updates the startup file when another slot is connected later', async () => {
    const h = harness({
      files: { [existing]: '{"agent": "claude", "slot": "slot1", "sisPort": 9091}' },
      running: [1, 2],
    });
    await h.session.startFromWorkspace(h.ctx(), existing);
    assert.equal(contextFile(h.files[existing]).agent, 'st');
    assert.equal(contextFile(h.files[existing]).slot, 'slot1');
    await h.runCommand('slot 2 status --connect-slot 2');
    assert.equal(contextFile(h.files[existing]).slot, 'slot2');
    assert.equal(contextFile(h.files[existing]).sisPort, 9092);
    assert.match(h.session.promptParagraph() ?? '', /default pds slot is 2 \(SIS port 9092\)/);
    await h.runCommand('down');
    assert.deepEqual(h.runs.at(-1)?.slice(-3), ['slot', '2', 'down']);
  });

  it('keeps writing to the file it created in cwd', async () => {
    const h = harness();
    await h.callTool({ args: ['slot', '1', 'up'], connectSlot: 1 });
    await h.callTool({ args: ['slot', '2', 'up'], connectSlot: 2 });
    assert.deepEqual(Object.keys(h.files), [existing]);
    assert.equal(contextFile(h.files[existing]).slot, 'slot2');
  });

  it('writes the existing invalid file after an ignored startup only once a slot is connected', async () => {
    const h = harness({ files: { [existing]: 'not json' } });
    await h.session.startFromWorkspace(h.ctx(), existing);
    assert.equal(h.files[existing], 'not json');
    await h.callTool({ args: ['slot', '2', 'up'], connectSlot: 2 });
    assert.equal(contextFile(h.files[existing]).slot, 'slot2');
  });

  it('writes when the startup flow only points interop at a stopped slot', async () => {
    const h = harness({
      files: { [existing]: '{"agent": "claude", "slot": "slot4", "sisPort": 9094}' },
      running: [],
    });
    await h.session.startFromWorkspace(h.ctx('rpc'), existing);
    assert.deepEqual(h.mcp.at(-1), { name: 'smalltalk-interop', port: '9094' });
    const value = contextFile(h.files[existing]);
    assert.equal(value.agent, 'st');
    assert.equal(value.pdsRoot, '/opt/pds');
    assert.equal(value.sisPort, 9094);
  });

  it('keeps the existing pdsRoot without pds', async () => {
    const h = harness({
      files: {
        [existing]: '{"agent": "claude", "slot": "slot1", "pdsRoot": "/old/pds", "sisPort": 9091}',
      },
      home: { problem: 'pharo-dev-spaces was not found.' },
    });
    await h.session.startFromWorkspace(h.ctx('rpc'), existing);
    const value = contextFile(h.files[existing]);
    assert.equal(value.agent, 'st');
    assert.equal(value.pdsRoot, '/old/pds');
  });

  it('warns without failing the connection when the file cannot be written', async () => {
    const h = harness({ failWrite: true });
    const result = await h.callTool({ args: ['slot', '2', 'up'], connectSlot: 2 });
    assert.equal(result.isError, undefined);
    assert.equal(result.details.interop?.slot, 2);
    const text = result.content[0]?.text ?? '';
    assert.match(text.split('\n').at(-1) ?? '', /^Warning: Could not write .*EACCES/);
    assert.deepEqual(
      h.notes.map((note) => note.level),
      ['warning'],
    );
  });

  it('adds the warning to /pds output and does not notify outside the TUI', async () => {
    const h = harness({ failWrite: true });
    await h.runCommand('slot 2 up --connect-slot 2', 'rpc');
    assert.match(h.messages.at(-1) ?? '', /Warning: Could not write .*EACCES/);
    assert.deepEqual(h.notes, []);
  });

  it('notifies a startup write failure in the TUI', async () => {
    const h = harness({
      files: { [existing]: '{"agent": "claude", "slot": "slot1", "sisPort": 9091}' },
      failWrite: true,
    });
    await h.session.startFromWorkspace(h.ctx(), existing);
    assert.ok(h.notes.some((note) => note.level === 'warning' && /EACCES/.test(note.message)));
  });

  it('does not undo a connection made while the startup check is running', async () => {
    const h = harness({
      files: { [existing]: '{"agent": "claude", "slot": "slot1", "sisPort": 9091}' },
      holdFirstStatus: true,
    });
    const flow = h.session.startFromWorkspace(h.ctx(), existing);
    await h.callTool({ args: ['slot', '2', 'up'], connectSlot: 2 });
    h.release();
    await flow;
    assert.equal(contextFile(h.files[existing]).slot, 'slot2');
    assert.deepEqual(h.mcp.at(-1), { name: 'smalltalk-interop', port: '9092' });
    assert.match(h.session.promptParagraph() ?? '', /default pds slot is 2 \(SIS port 9092\)/);
    await h.runCommand('status');
    assert.deepEqual(h.runs.at(-1)?.slice(-3), ['slot', '2', 'status']);
  });

  it('switches the default slot when only the git exclude step fails', async () => {
    const h = harness({ failExclude: true });
    const result = await h.callTool({ args: ['slot', '2', 'up'], connectSlot: 2 });
    assert.equal(result.isError, undefined);
    assert.equal(contextFile(h.files[existing]).slot, 'slot2');
    assert.match(
      result.content[0]?.text.split('\n').at(-1) ?? '',
      /^Warning: Wrote \/work\/repo\/pds-context\.json, but could not add it to \/work\/repo\/\.git\/info\/exclude: EROFS/,
    );
    assert.match(h.session.promptParagraph() ?? '', /default pds slot is 2 \(SIS port 9092\)/);
    await h.runCommand('status');
    assert.deepEqual(h.runs.at(-1)?.slice(-3), ['slot', '2', 'status']);
  });
});
