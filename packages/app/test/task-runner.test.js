'use strict';

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { tempDir } = require('../../core/test/temp');
const { createRunner } = require('../src/task-runner');

// A stand-in for the worker that answers with the thread it ran on.
const file = path.join(tempDir('turink-task-runner-'), 'worker.js');
fs.writeFileSync(
  file,
  `const { parentPort, threadId } = require('worker_threads');
parentPort.on('message', ({ taskId, input, options }) => {
  if (taskId === 'crash') throw new Error('broken');
  if (taskId === 'quit') process.exit(3);
  if (taskId === 'fail') return parentPort.postMessage({ type: 'error', error: { code: 'NOPE' }, payload: null, runId: 'r' });
  parentPort.postMessage({ type: 'start', runId: 'run-1' });
  parentPort.postMessage({ type: 'event', record: { event: 'log' } });
  setTimeout(() => parentPort.postMessage({ type: 'done', outcome: { threadId, input, options } }), input.wait || 0);
});
`
);

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

test('one task after another runs on the same worker, with its own hooks', async () => {
  const run = createRunner({ file });
  const seen = [];
  const first = await run('ok', { a: 1 }, { source: 'app' }, { onStart: (id) => seen.push(id), onEvent: (record) => seen.push(record.event) });
  assert.deepEqual([first.input, first.options, seen], [{ a: 1 }, { source: 'app' }, ['run-1', 'log']]);
  const second = await run('ok', {}, {});
  assert.equal(second.threadId, first.threadId);
  assert.equal(seen.length, 2);
});

test('a task asked for while another runs does not wait for it', async () => {
  const run = createRunner({ file });
  let slowDone = false;
  const slow = run('ok', { wait: 400 }, {}).then((outcome) => {
    slowDone = true;
    return outcome;
  });
  const quick = await run('ok', {}, {});
  assert.equal(slowDone, false);
  assert.notEqual((await slow).threadId, quick.threadId);
});

test('a failure is reported and its worker is not used again', async () => {
  const run = createRunner({ file });
  const before = await run('ok', {}, {});
  await assert.rejects(run('fail', {}, {}), (failure) => failure.error.code === 'NOPE' && failure.runId === 'r');
  assert.notEqual((await run('ok', {}, {})).threadId, before.threadId);
});

test('a worker that breaks or quits ends its task, and the next one still runs', async () => {
  const run = createRunner({ file });
  await assert.rejects(run('crash', {}, {}), (failure) => failure.error.message === 'broken');
  await assert.rejects(run('quit', {}, {}), (failure) => /unexpectedly \(3\)/.test(failure.error.message));
  assert.ok((await run('ok', {}, {})).threadId);
});

test('a worker left idle is let go', async () => {
  const run = createRunner({ file, idleMs: 30 });
  const first = await run('ok', {}, {});
  await pause(120);
  assert.notEqual((await run('ok', {}, {})).threadId, first.threadId);
});
