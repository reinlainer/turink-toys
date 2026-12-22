'use strict';

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { tempDir } = require('../../core/test/temp');
const { create } = require('../src/helper-watcher');

const dir = tempDir('turink-helper-watcher-');
const binary = path.join(dir, 'helper.js');
const log = path.join(dir, 'starts');
fs.writeFileSync(
  binary,
  `#!${process.execPath}
require('fs').appendFileSync(${JSON.stringify(log)}, process.pid + ' ' + process.argv.slice(2).join(' ') + '\\n');
console.log('{"event":"ready"}');
setInterval(() => {}, 1000);
`,
  { mode: 0o755 }
);

const starts = () => (fs.existsSync(log) ? fs.readFileSync(log, 'utf8').trim().split('\n') : []);
const pid = () => Number(starts().at(-1).split(' ')[0]);
const alive = (id) => {
  try {
    return process.kill(id, 0);
  } catch {
    return false;
  }
};
async function until(what) {
  for (let i = 0; i < 100; i += 1) {
    if (what()) return;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  assert.fail(`never: ${what}`);
}

test('a helper runs while it is wanted, comes back after it dies, and ends when it is not', async () => {
  const messages = [];
  const watcher = create({ binary, args: ['watch', '--dir', '/some where'], onMessage: (message) => messages.push(message) });
  try {
    watcher.set(true);
    watcher.set(true);
    await until(() => messages.length === 1);
    assert.deepEqual(starts().map((line) => line.replace(/^\d+ /, '')), ['watch --dir /some where']);
    process.kill(pid(), 'SIGKILL');
    await until(() => messages.length === 2);
    const second = pid();
    watcher.set(false);
    await until(() => !alive(second));
    assert.equal(watcher.running(), false);
    assert.equal(starts().length, 2);
  } finally {
    watcher.stop();
  }
});
