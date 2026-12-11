import assert from 'node:assert/strict';
import test from 'node:test';
import { createSlotStatus, nextBoundSlot, SLOT_STATUS_KEY, slotStatusText } from './slot-status.js';
import type { PdsResult } from './tool.js';

function result(
  fields: { exitCode?: number | null; slot?: number; isError?: true } = {},
): PdsResult {
  const r: PdsResult = {
    content: [{ type: 'text', text: '' }],
    details: {
      exitCode: fields.exitCode === undefined ? 0 : fields.exitCode,
      stdout: '',
      stderr: '',
      command: [],
      pdsHome: '/opt/pds',
      interop: fields.slot
        ? { server: 'smalltalk-interop', sisPort: '9001', slot: fields.slot }
        : null,
    },
  };
  if (fields.isError) r.isError = true;
  return r;
}

test('status key and text are stable', () => {
  assert.equal(SLOT_STATUS_KEY, 'st-slot');
  assert.equal(slotStatusText(3), '[slot3]');
});

test('a successful interop binding becomes the bound slot', () => {
  assert.equal(nextBoundSlot(undefined, ['slot', '2', 'up'], result({ slot: 2 })), 2);
  assert.equal(nextBoundSlot(1, ['slot', '2', 'up'], result({ slot: 2 })), 2);
});

test('down or reset of the bound slot clears it; other slots or failures keep it', () => {
  assert.equal(nextBoundSlot(1, ['slot', '1', 'down'], result()), undefined);
  assert.equal(nextBoundSlot(1, ['slot', '1', 'reset'], result()), undefined);
  assert.equal(nextBoundSlot(1, ['slot', '2', 'down'], result()), 1);
  assert.equal(nextBoundSlot(1, ['slot', '1', 'down'], result({ exitCode: 1, isError: true })), 1);
  assert.equal(nextBoundSlot(1, ['list-slots'], result()), 1);
  assert.equal(nextBoundSlot(1, ['slot', '1', 'status'], result()), 1);
});

test('reset with connectSlot rebinds instead of clearing', () => {
  assert.equal(nextBoundSlot(1, ['slot', '1', 'reset'], result({ slot: 1 })), 1);
});

test('the tracker calls setStatus only when the bound slot changes', () => {
  const calls: [string, string | undefined][] = [];
  const ui = { setStatus: (key: string, text: string | undefined) => calls.push([key, text]) };
  const status = createSlotStatus();
  status.apply(['list-slots'], result(), ui);
  status.apply(['slot', '1', 'up'], result({ slot: 1 }), ui);
  status.apply(['slot', '1', 'up'], result({ slot: 1 }), ui);
  status.apply(['slot', '1', 'down'], result(), ui);
  assert.deepEqual(calls, [
    ['st-slot', '[slot1]'],
    ['st-slot', undefined],
  ]);
  assert.equal(status.current(), undefined);
});
