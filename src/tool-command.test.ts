import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { type PdsCommandRequest, pdsCommandRequest } from './pds/command.js';
import {
  commandMessageOptions,
  handleToolCommand,
  type ToolCommandMessage,
} from './tool-command.js';

function setup(hasUI: boolean) {
  const messages: ToolCommandMessage[] = [];
  const notices: string[] = [];
  const executed: { request: PdsCommandRequest; signal: AbortSignal | undefined }[] = [];
  const signal = new AbortController().signal;
  const deps = {
    name: 'pds',
    parse: pdsCommandRequest,
    async execute(request: PdsCommandRequest, sig: AbortSignal | undefined) {
      executed.push({ request, signal: sig });
      return { content: [{ type: 'text', text: 'Exit code 0.' }], details: { exitCode: 0 } };
    },
    sendMessage: (message: ToolCommandMessage) => messages.push(message),
    notify: (message: string) => notices.push(message),
    hasUI,
    signal,
  };
  return { messages, notices, executed, deps, signal };
}

describe('handleToolCommand', () => {
  it('runs the tool with parsed args and sends its result as a custom message', async () => {
    const { messages, executed, deps, signal } = setup(true);
    await handleToolCommand('slot 1 up --connect-slot 1', deps);
    assert.deepEqual(executed, [
      { request: { args: ['slot', '1', 'up'], connectSlot: 1 }, signal },
    ]);
    assert.deepEqual(messages, [
      { customType: 'pds', content: 'Exit code 0.', display: true, details: { exitCode: 0 } },
    ]);
  });

  it('notifies a parse problem in the UI without running or sending', async () => {
    const { messages, notices, executed, deps } = setup(true);
    await handleToolCommand('', deps);
    assert.equal(executed.length, 0);
    assert.equal(messages.length, 0);
    assert.match(notices[0]!, /^Usage: \/pds/);
  });

  it('sends a parse problem as a message when there is no UI', async () => {
    const { messages, notices, executed, deps } = setup(false);
    await handleToolCommand('slot "1', deps);
    assert.equal(executed.length, 0);
    assert.equal(notices.length, 0);
    assert.equal(messages.length, 1);
    assert.match(messages[0]!.content, /unterminated " quote/);
    assert.deepEqual(messages[0]!.details, { problem: messages[0]!.content });
  });

  it('shows an animated progress line labelled with the command while the tool runs, then clears it', async () => {
    const { deps } = setup(true);
    const shown: (string | undefined)[] = [];
    let tick: (() => void) | undefined;
    let now = 0;
    await handleToolCommand(' build-snapshot ', {
      ...deps,
      progress: (text) => shown.push(text),
      timers: {
        now: () => now,
        setInterval: (fn) => {
          tick = fn;
          return 1;
        },
        clearInterval: () => {
          tick = undefined;
        },
      },
      async execute() {
        now += 1500;
        tick!();
        return { content: [{ type: 'text', text: 'Exit code 0.' }], details: {} };
      },
    });
    assert.deepEqual(shown, ['/pds build-snapshot.   1s', undefined]);
    assert.equal(tick, undefined);
  });

  it('does not start progress for a parse problem', async () => {
    const { deps } = setup(true);
    const shown: (string | undefined)[] = [];
    await handleToolCommand('', { ...deps, progress: (text) => shown.push(text) });
    assert.deepEqual(shown, []);
  });

  it('in RPC mode sends the result and parse problems with triggerTurn so ACP turns end', async () => {
    const { deps } = setup(true);
    const sent: [ToolCommandMessage, unknown][] = [];
    const notices: string[] = [];
    const rpc = {
      ...deps,
      messageOptions: commandMessageOptions({ mode: 'rpc' }),
      sendMessage: (message: ToolCommandMessage, options?: unknown) =>
        sent.push([message, options]),
      notify: (message: string) => notices.push(message),
    };
    await handleToolCommand('list-slots', rpc);
    await handleToolCommand('', rpc);
    assert.deepEqual(notices, []);
    assert.deepEqual(
      sent.map(([message, options]) => [message.content.slice(0, 13), options]),
      [
        ['Exit code 0.', { triggerTurn: true }],
        ['Usage: /pds <', { triggerTurn: true }],
      ],
    );
  });

  it('does not trigger a turn outside RPC mode', () => {
    assert.equal(commandMessageOptions({ mode: 'tui' }), undefined);
    assert.equal(commandMessageOptions({ mode: 'print' }), undefined);
  });
});
