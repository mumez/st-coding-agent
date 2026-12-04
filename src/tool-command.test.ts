import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { pdsCommandRequest, type PdsCommandRequest } from './slash-commands.js';
import { handleToolCommand, type ToolCommandMessage } from './tool-command.js';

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
});
