'use strict';

const fs = require('fs');
const { execFile } = require('child_process');
const { promisify } = require('util');
const { fail } = require('../../kernel/errors');
const lock = require('../../kernel/lock');
const store = require('./store');

const run = promisify(execFile);

// Starting, showing and quitting one Claude among several goes through a
// native helper, because only macOS's own application calls can address one
// process of an app that runs several times.
const HELPER = require('../../../native/helpers').helper('claude-windows');

// The helper waits up to a minute for the person to answer macOS's question
// about reopening a closed window.
const TIMEOUT_MS = 75 * 1000;
const LOCK_WAIT_MS = 20 * 1000;

const api = {
  // Kept as a property so tests can stand in for the real applications.
  async call(args, input = '') {
    try {
      const running = run(HELPER.binary, args, { timeout: TIMEOUT_MS, maxBuffer: 1024 * 1024 });
      running.child.stdin.on('error', () => {}).end(input);
      return JSON.parse((await running).stdout);
    } catch (err) {
      if (err.code === 'ENOENT') {
        fail('HELPER_MISSING', 'The claude-windows helper is not part of this build.', {
          hint: 'In a source checkout, run "npm run helpers" and try again. A release build always includes it.',
        });
      }
      throw err;
    }
  },
};

function real(folder) {
  try {
    return fs.realpathSync(folder);
  } catch {
    return folder;
  }
}

// What the helper's list says about the Claudes. `of` answers for one id.
// `others` are running ones on a folder that is not among them, and `unknown`
// counts those whose folder macOS did not reveal.
function describe({ app, processes }, claudes) {
  const byFolder = new Map();
  let fallback = null;
  let unknown = 0;
  for (const item of processes) {
    if (item.isDefault) fallback = fallback || item;
    else if (!item.folder) unknown += 1;
    else if (!byFolder.has(real(item.folder))) byFolder.set(real(item.folder), item);
  }
  const of = (id) => (id === store.DEFAULT_ID ? fallback : byFolder.get(real(store.folderOf(id)))) || null;
  const known = new Set(claudes.map((entry) => real(store.folderOf(entry.id))));
  const others = [...byFolder].filter(([folder]) => !known.has(folder)).map(([folder, item]) => ({ ...item, folder }));
  return { installed: Boolean(app), of, others, unknown };
}

async function state(claudes) {
  return describe(await api.call(['list']), claudes);
}

function target(id) {
  return id === store.DEFAULT_ID ? 'default' : store.folderOf(id);
}

// Changes to the list and starting a Claude happen one at a time, across the
// window and the command line. Two starts in a row wait for each other rather
// than failing, since each takes only a moment.
async function exclusive(runId, work) {
  const deadline = Date.now() + LOCK_WAIT_MS;
  let release = null;
  while (!release) {
    try {
      release = lock.acquire('claude', runId);
    } catch (err) {
      if (err.code !== 'LOCKED' || Date.now() > deadline) throw err;
      await new Promise((resolve) => setTimeout(resolve, 150));
    }
  }
  try {
    return await work();
  } finally {
    release();
  }
}

// Starts it unless it already runs. The helper looks once more right before
// starting, so one data folder never serves two processes.
async function start(id) {
  const outcome = await api.call(['launch', target(id)]);
  if (outcome.result === 'missing') {
    fail('CLAUDE_NOT_INSTALLED', 'The Claude desktop app is not installed on this Mac.', {
      hint: 'Install Claude into the Applications folder, then try again.',
    });
  }
  if (outcome.result !== 'launched' && outcome.result !== 'running') {
    fail('CLAUDE_START_FAILED', outcome.message || 'Claude did not start.', { hint: 'Try again in a moment.', retryable: true });
  }
  return outcome;
}

// Brings a Claude to the front, or starts it when it does not run. One started
// elsewhere on a folder of its own is named by that folder and only shown.
async function open(runId, id) {
  const elsewhere = id.startsWith('/');
  if (!elsewhere) store.find(store.load().claudes, id);
  const show = () => api.call(['show', elsewhere ? id : target(id)]);
  let outcome = await show();
  if (outcome.result === 'missing') {
    if (elsewhere) store.find([], id);
    if ((await exclusive(runId, () => start(id))).result === 'launched') return 'started';
    outcome = await show();
  }
  return outcome.result === 'shown' ? 'shown' : 'hidden';
}

function quit(id) {
  return api.call(['quit', target(id)]);
}

// Hands a sign-in link to one running Claude. The link goes to the helper on
// its standard input, so it is in no process's arguments.
function signIn(id, link) {
  return api.call(['sign-in', target(id)], link);
}

module.exports = Object.assign(api, { describe, state, exclusive, open, quit, signIn, HELPER });
