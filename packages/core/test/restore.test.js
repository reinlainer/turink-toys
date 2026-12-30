'use strict';

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { tempDir } = require('./temp');

// The journal is read from the home folder, so these runs live in a made-up
// one. Nothing here reaches the Trash: every case ends before anything moves.
process.env.HOME = tempDir('turink-restore-');
const { dirs } = require('../src/kernel/paths');
const { restoreRun } = require('../src/kernel/restore');

function record(id, task, result) {
  assert.ok(dirs.runs.startsWith(process.env.HOME));
  fs.mkdirSync(dirs.runs, { recursive: true });
  const events = [{ event: 'run.start', task }, ...(result ? [{ event: 'run.end', result }] : [])];
  fs.writeFileSync(path.join(dirs.runs, `${id}.ndjson`), events.map((e) => `${JSON.stringify(e)}\n`).join(''));
}

const CLEANUP = { tasks: ['disk.clean'], what: 'cleanup' };
const refusal = (pattern) => (err) => err.code === 'SRC_NOT_FOUND' && pattern.test(err.message);

test('only runs of the tasks a restore belongs to are taken', async () => {
  record('photos', 'images.trash', { trashed: [{ from: '/x', trashName: 'x' }] });
  await assert.rejects(restoreRun({}, 'photos', CLEANUP), refusal(/no cleanup recorded/));
  await assert.rejects(restoreRun({}, 'unknown', CLEANUP), refusal(/no cleanup recorded/));
});

test('a run that left nothing in the Trash says why', async () => {
  record('gone', 'disk.clean', { permanent: true, trashed: [{ from: '/x', trashName: null }] });
  record('empty', 'disk.clean', { trashed: [] });
  record('cut', 'disk.clean');
  await assert.rejects(restoreRun({}, 'gone', CLEANUP), refusal(/deleted permanently/));
  await assert.rejects(restoreRun({}, 'empty', CLEANUP), refusal(/moved nothing/));
  await assert.rejects(restoreRun({}, 'cut', CLEANUP), refusal(/moved nothing/));
});
