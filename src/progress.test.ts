import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  formatElapsed,
  PROGRESS_INTERVAL_MS,
  PROGRESS_WIDGET_KEY,
  type ProgressTimers,
  progressText,
  toolUpdateProgressSink,
  widgetProgressSink,
  withProgress,
} from './progress.js';

function fakeTimers() {
  let now = 0;
  let handler: (() => void) | undefined;
  let intervalMs: number | undefined;
  const timers: ProgressTimers = {
    now: () => now,
    setInterval(fn, ms) {
      handler = fn;
      intervalMs = ms;
      return 1;
    },
    clearInterval() {
      handler = undefined;
    },
  };
  return {
    timers,
    active: () => handler !== undefined,
    intervalMs: () => intervalMs,
    tick(ms = PROGRESS_INTERVAL_MS) {
      now += ms;
      handler?.();
    },
  };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe('progressText', () => {
  it('cycles one to three dots, padded, followed by elapsed time', () => {
    assert.equal(progressText('/pds build-snapshot', 0, 500), '/pds build-snapshot.   0s');
    assert.equal(progressText('/pds build-snapshot', 1, 1000), '/pds build-snapshot..  1s');
    assert.equal(progressText('/pds build-snapshot', 2, 1500), '/pds build-snapshot... 1s');
    assert.equal(progressText('/pds build-snapshot', 3, 2000), '/pds build-snapshot.   2s');
  });

  it('formats minutes once past 60 seconds', () => {
    assert.equal(formatElapsed(59_999), '59s');
    assert.equal(formatElapsed(65_000), '1m05s');
    assert.equal(formatElapsed(3_600_000), '60m00s');
  });
});

describe('withProgress', () => {
  it('shows nothing before the first tick, animates while running, and clears on success', async () => {
    const t = fakeTimers();
    const shown: (string | undefined)[] = [];
    const task = deferred<string>();
    const running = withProgress(
      (text) => shown.push(text),
      'pds list-slots',
      () => task.promise,
      t.timers,
    );
    assert.deepEqual(shown, []);
    assert.equal(t.intervalMs(), PROGRESS_INTERVAL_MS);
    t.tick();
    t.tick();
    task.resolve('done');
    assert.equal(await running, 'done');
    assert.deepEqual(shown, ['pds list-slots.   0s', 'pds list-slots..  1s', undefined]);
    assert.equal(t.active(), false);
  });

  it('clears and rethrows when the task fails', async () => {
    const t = fakeTimers();
    const shown: (string | undefined)[] = [];
    const task = deferred<string>();
    const running = withProgress(
      (text) => shown.push(text),
      'x',
      () => task.promise,
      t.timers,
    );
    t.tick();
    task.reject(new Error('boom'));
    await assert.rejects(running, /boom/);
    assert.deepEqual(shown, ['x.   0s', undefined]);
    assert.equal(t.active(), false);
  });

  it('runs the task directly without a sink', async () => {
    const t = fakeTimers();
    assert.equal(await withProgress(undefined, 'x', async () => 7, t.timers), 7);
    assert.equal(t.intervalMs(), undefined);
  });
});

describe('progress sinks', () => {
  it('draw a widget line only in the TUI', () => {
    const widgets: [string, string[] | undefined][] = [];
    const ui = {
      setWidget: (key: string, content: string[] | undefined) => widgets.push([key, content]),
    };
    assert.equal(widgetProgressSink({ mode: 'rpc', ui }), undefined);
    assert.equal(widgetProgressSink({ mode: 'print', ui }), undefined);
    const sink = widgetProgressSink({ mode: 'tui', ui })!;
    sink('x.   0s');
    sink(undefined);
    assert.deepEqual(widgets, [
      [PROGRESS_WIDGET_KEY, ['x.   0s']],
      [PROGRESS_WIDGET_KEY, undefined],
    ]);
  });

  it('stream partial tool results only in the TUI and ignore the clear', () => {
    const updates: unknown[] = [];
    const onUpdate = (partial: unknown) => updates.push(partial);
    assert.equal(toolUpdateProgressSink({ mode: 'rpc' }, onUpdate), undefined);
    assert.equal(toolUpdateProgressSink({ mode: 'tui' }, undefined), undefined);
    const sink = toolUpdateProgressSink({ mode: 'tui' }, onUpdate)!;
    sink('pds build-snapshot.   0s');
    sink(undefined);
    assert.deepEqual(updates, [
      { content: [{ type: 'text', text: 'pds build-snapshot.   0s' }], details: undefined },
    ]);
  });
});
