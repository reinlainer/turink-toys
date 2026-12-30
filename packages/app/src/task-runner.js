'use strict';

const path = require('path');
const { Worker } = require('worker_threads');

// Runs tasks off the main process, one at a time per worker thread. Loading the
// core takes far longer than most tasks do, so a finished worker is kept for
// the next task instead of being thrown away. A screen that reads its state
// every few seconds would otherwise load the whole core each time.
//
// A task still has its worker to itself: one asked for while another runs gets
// a worker of its own, so a long clean never holds up a status read. Only one
// idle worker is kept, and only for a while. A worker whose task failed is not
// used again, so nothing the failure left half done reaches the next task.

const IDLE_MS = 60 * 1000;

function createRunner({ file = path.join(__dirname, 'task-worker.js'), idleMs = IDLE_MS } = {}) {
  let idle = null;
  let retire = null;

  function take() {
    clearTimeout(retire);
    const worker = idle || new Worker(file);
    idle = null;
    worker.ref();
    return worker;
  }

  function giveBack(worker) {
    if (idle) {
      worker.terminate();
      return;
    }
    idle = worker;
    // Neither the spare worker nor its timer keeps the app from quitting.
    worker.unref();
    // A spare worker that fails between tasks is dropped, not handed out.
    const drop = () => {
      if (idle === worker) idle = null;
    };
    worker.once('error', drop);
    worker.once('exit', drop);
    retire = setTimeout(() => {
      if (idle === worker) idle = null;
      worker.terminate();
    }, idleMs);
    retire.unref();
  }

  // Resolves with the outcome, or rejects with { error, payload, runId } as the
  // core reported it.
  return function run(taskId, input, options, hooks = {}) {
    return new Promise((resolve, reject) => {
      const worker = take();
      const settle = (finish, value) => {
        worker.removeAllListeners();
        finish(value);
      };
      const crashed = (message) => settle(reject, { error: { code: 'FAILED', message, retryable: false } });

      worker.removeAllListeners();
      worker.on('message', (message) => {
        if (message.type === 'start') {
          if (hooks.onStart) hooks.onStart(message.runId);
        } else if (message.type === 'event') {
          if (hooks.onEvent) hooks.onEvent(message.record);
        } else {
          if (message.type === 'done') {
            settle(resolve, message.outcome);
            giveBack(worker);
          } else {
            settle(reject, message);
            worker.terminate();
          }
        }
      });
      worker.on('error', (err) => crashed(err.message));
      worker.on('exit', (code) => crashed(`The task stopped unexpectedly (${code}).`));
      worker.postMessage({ taskId, input, options });
    });
  };
}

module.exports = { createRunner };
