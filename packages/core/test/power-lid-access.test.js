'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { execFileSync, spawnSync } = require('child_process');
const { tempDir } = require('./temp');

require('../src');
const lidAccess = require('../src/tasks/power/lid-access');
const { runTask } = require('../src/kernel/execute');

// Only the parts that need no root are tested. Granting writes a sudoers rule
// and registers a system daemon, which a test run must never do.

const NOW = () => Math.floor(Date.now() / 1000);

test('the sudoers rule allows the two pmset commands and passes visudo', () => {
  const dir = tempDir('lid-rule-');
  const rule = lidAccess.sudoersRule('someone');
  const lines = rule.split('\n').filter((line) => line && !line.startsWith('#'));
  assert.deepEqual(lines, [
    'someone ALL = (root) NOPASSWD: /usr/bin/pmset -a disablesleep 0, /usr/bin/pmset -a disablesleep 1',
  ]);
  const file = path.join(dir, 'rule');
  fs.writeFileSync(file, rule, { mode: 0o440 });
  execFileSync('/usr/sbin/visudo', ['-cf', file], { stdio: 'pipe' });
});

test('a user name that could change the rule is refused', () => {
  for (const bad of ['ALL', 'a b', 'x,y', 'root\nALL', '%admin', '#0', '', '-n']) {
    assert.throws(() => lidAccess.sudoersRule(bad), /Refusing/, JSON.stringify(bad));
  }
});

test('the access files are named per user and the staging rule is one sudo skips', () => {
  const where = lidAccess.locations(501);
  assert.equal(where.rule, '/etc/sudoers.d/turink-toys-lid-501');
  assert.ok(path.basename(where.ruleStaging).includes('.'));
  assert.equal(where.plist, '/Library/LaunchDaemons/com.turink.toys.lid-watch-501.plist');
  assert.equal(where.restoreFile, '/Library/Application Support/turink-toys/lid-501/restore-at');
  assert.equal(lidAccess.state(999999), 'none');
});

test('the watch daemon is a valid property list that runs every minute and at boot', () => {
  const dir = tempDir('lid-plist-');
  const file = path.join(dir, 'watch.plist');
  fs.writeFileSync(file, lidAccess.watchPlist(501));
  execFileSync('/usr/bin/plutil', ['-lint', file], { stdio: 'pipe' });
  const parsed = JSON.parse(execFileSync('/usr/bin/plutil', ['-convert', 'json', '-o', '-', file], { encoding: 'utf8' }));
  assert.equal(parsed.Label, 'com.turink.toys.lid-watch-501');
  assert.equal(parsed.StartInterval, 60);
  assert.equal(parsed.RunAtLoad, true);
  assert.equal(parsed.EnvironmentVariables.RESTORE_FILE, lidAccess.locations(501).restoreFile);
  assert.deepEqual(parsed.ProgramArguments.slice(0, 2), ['/bin/sh', '-c']);
  assert.equal(parsed.ProgramArguments[2], lidAccess.watchScript());
});

// The daemon's script, run with a stand-in for pmset that records its
// arguments instead of changing the Mac.
function runWatch(setup, { pmsetFails = false } = {}) {
  const dir = tempDir('lid-watch-');
  const log = path.join(dir, 'pmset.log');
  const fake = path.join(dir, 'pmset');
  fs.writeFileSync(fake, `#!/bin/sh\necho "$@" >> "${log}"\nexit ${pmsetFails ? 1 : 0}\n`, { mode: 0o755 });
  const restoreFile = path.join(dir, 'restore-at');
  setup(restoreFile, dir);
  const result = spawnSync('/bin/sh', ['-c', lidAccess.watchScript(fake)], {
    env: { RESTORE_FILE: restoreFile },
    encoding: 'utf8',
  });
  assert.equal(result.status, pmsetFails ? 1 : 0, result.stderr);
  const calls = fs.existsSync(log) ? fs.readFileSync(log, 'utf8').trim().split('\n') : [];
  return { calls, left: fs.existsSync(restoreFile) || isLink(restoreFile) };
}

const isLink = (file) => {
  try {
    return fs.lstatSync(file).isSymbolicLink();
  } catch {
    return false;
  }
};

test('the watch daemon waits until the restore time and then turns sleep back on once', () => {
  const future = runWatch((file) => fs.writeFileSync(file, String(NOW() + 600)));
  assert.deepEqual(future, { calls: [], left: true });

  const past = runWatch((file) => fs.writeFileSync(file, String(NOW() - 5)));
  assert.deepEqual(past, { calls: ['-a disablesleep 0'], left: false });

  const none = runWatch(() => {});
  assert.deepEqual(none, { calls: [], left: false });
});

test('the watch daemon treats the file as data and errs towards restoring sleep', () => {
  const junk = runWatch((file) => fs.writeFileSync(file, '$(touch /tmp/x); rm -rf ~'));
  assert.deepEqual(junk, { calls: ['-a disablesleep 0'], left: false });

  const huge = runWatch((file) => fs.writeFileSync(file, '9'.repeat(40)));
  assert.deepEqual(huge.calls, [], 'sixteen digits is far in the future, not an overflow to the past');

  const linked = runWatch((file, dir) => {
    fs.writeFileSync(path.join(dir, 'elsewhere'), '1');
    fs.symlinkSync(path.join(dir, 'elsewhere'), file);
  });
  assert.deepEqual(linked, { calls: [], left: true });

  const folder = runWatch((file) => fs.mkdirSync(file));
  assert.deepEqual(folder, { calls: [], left: true });
});

test('a failed pmset keeps the restore time so the next run tries again', () => {
  const failed = runWatch((file) => fs.writeFileSync(file, String(NOW() - 5)), { pmsetFails: true });
  assert.deepEqual(failed, { calls: ['-a disablesleep 0'], left: true });
});

test('without the access and without root, power.lid stops before changing anything', async () => {
  if (process.getuid() === 0 || lidAccess.state() === 'granted') return;
  await assert.rejects(
    runTask('power.lid', { sleep: 'on' }, { source: 'test', ephemeral: true }),
    (failure) => {
      const error = failure.error || failure;
      assert.equal(error.code, 'NEEDS_PRIVILEGE');
      assert.match(error.hint, /power\.lid-access/);
      return true;
    }
  );
});
