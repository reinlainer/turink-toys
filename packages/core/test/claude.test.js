'use strict';

const { test, beforeEach } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { tempDir } = require('./temp');

// A home folder of its own, set before anything reads it, and a stand-in for
// the native helper and the Trash. No Claude is started, quit or removed here.
process.env.HOME = tempDir('turink-claude-');

require('../src/index');
const { runTask } = require('../src/kernel/execute');
const trash = require('../src/kernel/trash');
const store = require('../src/tasks/claude/store');
const windows = require('../src/tasks/claude/windows');
const accounts = require('../src/tasks/claude/mail-accounts');
const { fakeKeychain } = require('./fake-keychain');

let running;
let calls;
let answers;

beforeEach(() => {
  fs.rmSync(store.ROOT, { recursive: true, force: true });
  running = [{ pid: 10, folder: null, isDefault: true }];
  calls = [];
  answers = {};
  windows.call = async (args) => {
    if (args[0] === 'list') return { app: '/Applications/Claude.app', processes: running };
    calls.push(args);
    if (answers[args[0]]) return answers[args[0]];
    const item = running.find((p) => (args[1] === 'default' ? p.isDefault : p.folder === args[1]));
    if (args[0] === 'launch') {
      if (item) return { result: 'running', pid: item.pid };
      running.push({ pid: 100 + running.length, folder: args[1], isDefault: false });
      return { result: 'launched' };
    }
    if (args[0] === 'quit') running = running.filter((p) => p !== item);
    return { result: item ? { show: 'shown', quit: 'quit' }[args[0]] : 'missing' };
  };
  trash.moveToTrash = async (target) => {
    fs.rmSync(target, { recursive: true });
    return { ok: true, trashName: path.basename(target) };
  };
});

const call = async (id, input = {}, options) => (await runTask(id, input, options)).result;
const refused = (code) => (err) => err.code === code || assert.fail(`${err.code}, not ${code}`);
async function confirmed(id, input) {
  const err = await runTask(id, input).then(() => assert.fail('ran without a confirmation'), (e) => e);
  assert.equal(err.code, 'NEEDS_CONFIRM');
  return call(id, input, { confirm: err.payload.plan.hash });
}
function saved(list, folders = []) {
  fs.mkdirSync(store.FOLDERS, { recursive: true });
  for (const name of folders) fs.mkdirSync(path.join(store.FOLDERS, name), { recursive: true });
  fs.writeFileSync(store.FILE, typeof list === 'string' ? list : JSON.stringify(list));
}

test('a list and sign-ins from an earlier build carry on as they are', async () => {
  saved([{ id: 'default', name: 'Personal' }, { id: 'claude-2', name: 'Team' }], ['claude-2', 'claude-3']);
  const before = fs.readFileSync(store.FILE, 'utf8');
  fs.writeFileSync(path.join(store.folderOf('claude-2'), 'config.json'), JSON.stringify({ 'oauth:tokenCacheV2': 'secret-value' }));
  fs.writeFileSync(path.join(store.folderOf('claude-3'), 'config.json'), '{"locale":"ko"}');
  running.push({ pid: 11, folder: store.folderOf('claude-2'), isDefault: false });

  const result = await call('claude.list');
  assert.deepEqual(result.claudes.map((c) => [c.id, c.name, c.isDefault, c.running, c.signedIn]), [
    ['default', 'Personal', true, true, false],
    ['claude-2', 'Team', false, true, true],
    ['claude-3', 'Claude 3', false, false, false],
  ]);
  assert.ok(!JSON.stringify(result).includes('secret-value'));
  assert.equal(fs.readFileSync(store.FILE, 'utf8'), before, 'reading the list wrote to it');
});

test('a new Claude gets a name, a private folder and a free id, and starts when opened', async () => {
  saved([{ id: 'default', name: 'Claude' }], ['claude-2']);
  const made = await call('claude.create', { name: ' 회사 팀 ' });
  assert.deepEqual(made, { id: 'claude-3', name: '회사 팀' });
  assert.equal(fs.statSync(store.folderOf('claude-3')).mode & 0o777, 0o700);
  assert.deepEqual(calls, [], 'creating does not start anything');

  assert.equal((await call('claude.open', { id: 'claude-3' })).state, 'started');
  assert.equal((await call('claude.open', { id: 'claude-3' })).state, 'shown');
  assert.equal(running.filter((p) => p.folder === store.folderOf('claude-3')).length, 1);
  assert.deepEqual(calls.at(-1), ['show', store.folderOf('claude-3')]);
});

test('two opens at once start it once', async () => {
  const { id } = await call('claude.create', { name: 'Work' });
  // A helper that takes its time and would start a second one if asked to.
  const helper = windows.call;
  let starting = 0;
  windows.call = async (args) => {
    if (args[0] !== 'launch') return helper(args);
    starting += 1;
    assert.equal(starting, 1, 'two starts at the same time');
    await new Promise((resolve) => setTimeout(resolve, 60));
    starting -= 1;
    return helper(args);
  };
  const states = await Promise.all([call('claude.open', { id }), call('claude.open', { id })]);
  assert.deepEqual(states.map((s) => s.state).sort(), ['shown', 'started']);
});

test('the default Claude is opened without a data folder', async () => {
  running = [];
  await call('claude.open', { id: 'default' });
  assert.deepEqual(calls, [['show', 'default'], ['launch', 'default']]);
});

test('opening reports a missing app, a failed start and a window that stays closed', async () => {
  running = [];
  answers.launch = { result: 'missing' };
  await assert.rejects(call('claude.open', { id: 'default' }), refused('CLAUDE_NOT_INSTALLED'));
  answers.launch = { result: 'error', message: 'no' };
  await assert.rejects(call('claude.open', { id: 'default' }), refused('CLAUDE_START_FAILED'));
  answers = { show: { result: 'denied' } };
  assert.equal((await call('claude.open', { id: 'default' })).state, 'hidden');
  await assert.rejects(call('claude.open', { id: '../Claude' }), refused('CLAUDE_UNKNOWN'));
});

test('one started elsewhere on its own folder is listed and can be shown, not started', async () => {
  running.push({ pid: 12, folder: '/elsewhere/data', isDefault: false });
  assert.deepEqual((await call('claude.list')).others, [{ folder: '/elsewhere/data' }]);
  assert.equal((await call('claude.open', { id: '/elsewhere/data' })).state, 'shown');
  assert.deepEqual(calls, [['show', '/elsewhere/data']]);
  await assert.rejects(call('claude.open', { id: '/elsewhere/other' }), refused('CLAUDE_UNKNOWN'));
});

test('names are kept apart and checked', async () => {
  const { id } = await call('claude.create', { name: 'Work' });
  await assert.rejects(call('claude.create', { name: 'work' }), refused('CLAUDE_NAME_TAKEN'));
  await assert.rejects(call('claude.create', { name: '   ' }), refused('CLAUDE_NAME_INVALID'));
  await assert.rejects(call('claude.rename', { id, name: 'x'.repeat(61) }), refused('CLAUDE_NAME_INVALID'));
  assert.equal((await call('claude.rename', { id, name: 'WORK' })).name, 'WORK');
  await call('claude.rename', { id: 'default', name: 'Personal' });
  assert.deepEqual((await call('claude.list')).claudes.map((c) => c.name), ['Personal', 'WORK']);
});

test('added Claudes change places below the default one, which stays first', async () => {
  saved([{ id: 'claude-2', name: 'Work' }, { id: 'default', name: 'Mine' }, { id: 'claude-3', name: 'Team' }, { id: 'claude-4', name: 'Lab' }], ['claude-2', 'claude-3', 'claude-4']);
  const order = async () => (await call('claude.list')).claudes.map((c) => c.id.replace('claude-', '')).join(' ');
  assert.equal(await order(), 'default 2 3 4');
  assert.deepEqual(await call('claude.reorder', { id: 'claude-4', position: 1 }), { id: 'claude-4', position: 1 });
  assert.equal(await order(), 'default 4 2 3');
  assert.equal((await call('claude.reorder', { id: 'claude-4', position: 99 })).position, 3);
  assert.equal(await order(), 'default 2 3 4');
  await call('claude.reorder', { id: 'claude-2', position: 2 });
  await call('claude.create', { name: 'New' });
  await call('claude.rename', { id: 'claude-3', name: 'Office' });
  assert.equal(await order(), 'default 3 2 4 5');
  assert.equal(store.load().claudes[0].name, 'Mine');
  await assert.rejects(call('claude.reorder', { id: 'default', position: 2 }), refused('INVALID_INPUT'));
  await assert.rejects(call('claude.reorder', { id: 'claude-9', position: 1 }), refused('CLAUDE_UNKNOWN'));
});

test('quitting names the one Claude, waits for a confirmation and touches no other', async () => {
  const { id } = await call('claude.create', { name: 'Work' });
  await assert.rejects(call('claude.quit', { id }), refused('CLAUDE_NOT_RUNNING'));
  await call('claude.open', { id });
  calls = [];
  assert.deepEqual(await confirmed('claude.quit', { id }), { id, quit: true });
  assert.deepEqual(calls, [['quit', store.folderOf(id)]]);
  assert.deepEqual(running.map((p) => p.pid), [10]);

  await call('claude.open', { id });
  answers.quit = { result: 'waiting' };
  assert.equal((await confirmed('claude.quit', { id })).quit, false);
});

test('a confirmation for one process does not quit the one started since', async () => {
  const { id } = await call('claude.create', { name: 'Work' });
  await call('claude.open', { id });
  const err = await runTask('claude.quit', { id }).catch((e) => e);
  running.find((p) => p.folder).pid = 999;
  await assert.rejects(runTask('claude.quit', { id }, { confirm: err.payload.plan.hash }), refused('PLAN_MISMATCH'));
});

test('removing needs it off, never takes the default, and moves the folder to the Trash', async () => {
  const { id } = await call('claude.create', { name: 'Work' });
  await assert.rejects(call('claude.remove', { id: 'default' }), refused('CLAUDE_PROTECTED'));
  await call('claude.open', { id });
  await assert.rejects(call('claude.remove', { id }), refused('CLAUDE_RUNNING'));
  running = [{ pid: 13, folder: null, isDefault: false }];
  await assert.rejects(call('claude.remove', { id }), refused('CLAUDE_RUNNING'), 'a Claude on an unknown folder may be this one');

  running = [];
  const folder = store.folderOf(id);
  const result = await confirmed('claude.remove', { id });
  assert.deepEqual(result.trashed, [{ from: folder, trashName: id }]);
  assert.ok(!fs.existsSync(folder));
  assert.deepEqual((await call('claude.list')).claudes.map((c) => c.id), ['default']);
});

test('an address leaves with its Claude and never comes with a new one', async () => {
  fakeKeychain(accounts);
  const account = { user: 'a@example.test', password: 'pw', server: 'imap.example.test', port: 993, security: 'tls' };
  const { id } = await call('claude.create', { name: 'Work' });
  accounts.link(id, accounts.save(account).id);
  await confirmed('claude.remove', { id });
  assert.deepEqual([accounts.links(), accounts.read()], [{}, []]);

  accounts.link(id, accounts.save(account).id);
  assert.equal((await call('claude.create', { name: 'New' })).id, id, 'the id is given out again');
  assert.deepEqual([accounts.links(), accounts.read()], [{}, []]);
});

test('settings that are empty say nothing about a sign-in', () => {
  saved([], ['claude-2']);
  assert.equal(store.signedIn('claude-2'), false);
  fs.writeFileSync(store.configOf('claude-2'), '');
  assert.equal(store.signedIn('claude-2'), null);
  fs.writeFileSync(store.configOf('claude-2'), '{}');
  assert.equal(store.signedIn('claude-2'), false);
});

test('a folder that stays put keeps its Claude on the list', async () => {
  const { id } = await call('claude.create', { name: 'Work' });
  trash.moveToTrash = async () => ({ ok: false, reason: 'no' });
  await assert.rejects(confirmed('claude.remove', { id }), refused('CLAUDE_REMOVE_FAILED'));
  assert.equal((await call('claude.list')).claudes.length, 2);
});

test('a damaged list falls back to the folders and is set aside, not lost', async () => {
  saved('{ broken', ['claude-2']);
  const listed = await call('claude.list');
  assert.equal(listed.damaged, true);
  assert.deepEqual(listed.claudes.map((c) => c.id), ['default', 'claude-2']);
  assert.equal(fs.readFileSync(store.FILE, 'utf8'), '{ broken');
  await call('claude.rename', { id: 'claude-2', name: 'Team' });
  const aside = fs.readdirSync(store.ROOT).find((name) => name.includes('.damaged-'));
  assert.equal(fs.readFileSync(path.join(store.ROOT, aside), 'utf8'), '{ broken');
  assert.equal((await call('claude.list')).damaged, false);
});

test('an id from the file can never point outside the data folders', async () => {
  saved([{ id: '../../Claude', name: 'Bad' }, { id: '..', name: 'Up' }, { id: 'claude-2', name: 'A' }, { id: 'claude-2', name: 'B' }, null]);
  assert.deepEqual((await call('claude.list')).claudes.map((c) => c.name), ['Claude', 'A']);
});
