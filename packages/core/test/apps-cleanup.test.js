'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { tempDir } = require('./temp');

// Moving to the Trash is replaced before the removal code loads, so these
// tests never touch the real Trash. The pending list is likewise redirected
// to a scratch file or replaced, never the person's own.
const trash = require('../src/kernel/trash');
const moves = [];
let refuse = () => null;
trash.moveToTrash = async (target) => {
  moves.push(target);
  const refusal = refuse(target);
  if (refusal) return { ok: false, ...refusal };
  return { ok: true, trashName: path.basename(target) };
};

const leftovers = require('../src/tasks/apps/leftovers');
const { trashPlanned } = require('../src/tasks/apps/removal');
const { hasFullDiskAccess } = require('../src/kernel/access');
const { hashPlan } = require('../src/kernel/plan');
require('../src/tasks/apps/uninstall');
const registry = require('../src/kernel/registry');

const HOME = os.homedir();
const containers = path.join(HOME, 'Library', 'Containers');
const groups = path.join(HOME, 'Library', 'Group Containers');

function fakeRun() {
  return { id: 'run-test', warnings: [], progress() {}, warn(code, data) { this.warnings.push({ code, ...data }); } };
}

function reset(rule = () => null) {
  moves.length = 0;
  refuse = rule;
}

const protectedRefusal = { protected: true, reason: 'protected', detail: 'Code=513' };

test('a protected refusal stops further protected folders but not ordinary ones', async () => {
  reset((target) => (target.startsWith(containers) ? protectedRefusal : null));
  const items = [
    { app: 'Chat', kind: 'app', path: '/Applications/Chat.app', bytes: 10 },
    { app: 'Chat', kind: 'data', path: path.join(containers, 'com.example.chat'), bytes: 0, protected: true },
    { app: 'Chat', kind: 'data', path: path.join(groups, 'TEAM.com.example.chat'), bytes: 0, protected: true },
    { app: 'Chat', kind: 'data', path: path.join(HOME, 'Library', 'Caches', 'com.example.chat'), bytes: 5 },
  ];
  const outcome = await trashPlanned(fakeRun(), items);
  assert.deepStrictEqual(outcome.removedApps, ['Chat']);
  assert.strictEqual(outcome.freed, 15);
  // The group container is reported without being tried.
  assert.ok(!moves.includes(items[2].path));
  assert.deepStrictEqual(
    outcome.failed.map((item) => [path.basename(item.path), item.protected, item.app, item.kind]),
    [
      ['com.example.chat', true, 'Chat', 'data'],
      ['TEAM.com.example.chat', true, 'Chat', 'data'],
    ]
  );
});

test('an app that cannot be moved keeps its data in place', async () => {
  reset((target) => (target.endsWith('.app') ? { reason: 'denied' } : null));
  const items = [
    { app: 'Chat', kind: 'app', path: '/Applications/Chat.app', bytes: 10 },
    { app: 'Chat', kind: 'data', path: path.join(HOME, 'Library', 'Caches', 'com.example.chat'), bytes: 5 },
  ];
  const outcome = await trashPlanned(fakeRun(), items);
  assert.deepStrictEqual(outcome.removedApps, []);
  assert.deepStrictEqual(moves, ['/Applications/Chat.app']);
});

test('a removal keeps the data it could not move on the pending list, only when the app went', async () => {
  reset((target) => (target.startsWith(containers) ? protectedRefusal : null));
  const remembered = [];
  const original = leftovers.remember;
  leftovers.remember = (entries) => remembered.push(...entries);
  try {
    const plan = {
      items: [
        { app: 'Chat', kind: 'app', bundleId: 'com.example.chat', path: '/Applications/Chat.app', bytes: 10 },
        { app: 'Chat', kind: 'data', path: path.join(containers, 'com.example.chat'), bytes: 0, protected: true },
      ],
    };
    const result = await registry.get('apps.uninstall').execute(fakeRun(), { apps: ['Chat'] }, plan);
    assert.deepStrictEqual(result.pending, [path.join(containers, 'com.example.chat')]);
    assert.strictEqual(remembered.length, 1);
    assert.strictEqual(remembered[0].bundleId, 'com.example.chat');
    assert.strictEqual(remembered[0].run, 'run-test');
    assert.strictEqual(remembered[0].app, 'Chat');
  } finally {
    leftovers.remember = original;
  }
});

test('the pending list drops folders that are gone and apps installed again, keeping the first date', () => {
  const root = tempDir('turink-leftovers-');
  const file = path.join(root, 'state', 'app-leftovers.json');
  const kept = path.join(root, 'kept');
  const moved = path.join(root, 'moved');
  const reinstalled = path.join(root, 'reinstalled');
  for (const dir of [kept, moved, reinstalled]) fs.mkdirSync(dir);

  leftovers.remember(
    [
      { app: 'A', bundleId: 'com.a', path: kept, run: 'r1', since: '2026-12-01T00:00:00.000Z' },
      { app: 'B', bundleId: 'com.b', path: moved, run: 'r1', since: '2026-12-01T00:00:00.000Z' },
      { app: 'C', bundleId: 'com.c', path: reinstalled, run: 'r1', since: '2026-12-01T00:00:00.000Z' },
    ],
    file
  );
  // Left behind again later: the entry is updated but keeps its first date.
  leftovers.remember([{ app: 'A', bundleId: 'com.a', path: kept, run: 'r2', since: '2026-12-07T00:00:00.000Z' }], file);
  fs.rmdirSync(moved);

  const waiting = leftovers.pending([{ bundleId: 'com.c' }], file);
  assert.deepStrictEqual(waiting.map((item) => [item.path, item.run, item.since]), [
    [kept, 'r2', '2026-12-01T00:00:00.000Z'],
  ]);
  // The dropped entries are gone from the file too.
  assert.strictEqual(JSON.parse(fs.readFileSync(file, 'utf8')).items.length, 1);

  leftovers.forget([kept], file);
  assert.deepStrictEqual(leftovers.pending([], file), []);
});

test('an unreadable pending list reads as empty', () => {
  const root = tempDir('turink-leftovers-');
  const file = path.join(root, 'broken.json');
  fs.writeFileSync(file, '{ not json');
  assert.deepStrictEqual(leftovers.pending([], file), []);
});

test('full disk access is read from whether the probe opens', () => {
  const root = tempDir('turink-access-');
  const readable = path.join(root, 'readable');
  fs.writeFileSync(readable, 'x');
  const locked = path.join(root, 'locked');
  fs.writeFileSync(locked, 'x');
  fs.chmodSync(locked, 0o000);
  try {
    assert.strictEqual(hasFullDiskAccess([{ path: path.join(root, 'missing'), kind: 'file' }]), null);
    assert.strictEqual(
      hasFullDiskAccess([
        { path: path.join(root, 'missing'), kind: 'file' },
        { path: readable, kind: 'file' },
      ]),
      true
    );
    assert.strictEqual(hasFullDiskAccess([{ path: root, kind: 'dir' }]), true);
    if (process.getuid() !== 0) assert.strictEqual(hasFullDiskAccess([{ path: locked, kind: 'file' }]), false);
  } finally {
    fs.chmodSync(locked, 0o600);
  }
});

test('granting access between a plan and its confirmation leaves the plan hash unchanged', () => {
  const items = [{ app: 'Chat', kind: 'data', path: '/x', bytes: 0, protected: true }];
  assert.strictEqual(hashPlan({ items, needsFullDiskAccess: true }), hashPlan({ items }));
});
