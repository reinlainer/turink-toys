'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const { draw } = require('../src/thumbnailer');
const { helper } = require('@turink/core/native/helpers');

const { binary } = helper('thumbnails');
const skip = !fs.existsSync(binary) && 'the native helpers are not built';
const PHOTO = path.join(__dirname, '..', 'assets', 'generated', 'icon.png');

function tempDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'turink-thumbnailer-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

const run = (size, jobs, options) =>
  new Promise((resolve) => {
    const settled = [];
    draw(size, jobs, (job, drawn) => settled.push([path.basename(job.file), drawn]) === jobs.length && resolve(settled), options);
  });

test('a file that cannot be read fails on its own and the others are drawn', { skip }, async (t) => {
  const dir = tempDir(t);
  const files = ['broken.jpg', 'broken.mp4', 'broken.pdf', 'broken.heic', 'empty.jpg'].map((name) => path.join(dir, name));
  for (const file of files) fs.writeFileSync(file, file.includes('empty') ? '' : 'not a photo');
  const photo = path.join(dir, '사진.png');
  fs.copyFileSync(PHOTO, photo);
  const jobs = [...files, photo].map((file, i) => ({ file, out: path.join(dir, `${i}.png`) }));

  const settled = new Map(await run(128, jobs));
  assert.strictEqual(settled.get('사진.png'), true);
  for (const file of files) assert.strictEqual(settled.get(path.basename(file)), false, file);
  const png = fs.readFileSync(jobs[5].out);
  assert.deepStrictEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [128, 128]);
  assert.ok(!fs.readdirSync(dir).some((name) => name.endsWith('.part')));
});

test('files of the same name in different folders keep apart', { skip }, async (t) => {
  const dir = tempDir(t);
  const jobs = ['a', 'b'].map((name) => {
    fs.mkdirSync(path.join(dir, name));
    const file = path.join(dir, name, 'same.png');
    fs.copyFileSync(PHOTO, file);
    return { file, out: path.join(dir, `${name}.png`) };
  });
  await run(256, jobs);
  for (const job of jobs) assert.ok(fs.existsSync(job.out));
});

test('every file is settled when the helper cannot run', async () => {
  const jobs = [{ file: '/a.jpg', out: '/tmp/a' }, { file: '/b.jpg', out: '/tmp/b' }];
  assert.deepStrictEqual(await run(128, jobs, { binary: '/nowhere/thumbnails' }), [['a.jpg', false], ['b.jpg', false]]);
});

test('a photo is drawn at the size asked for and answers with its own', { skip }, async (t) => {
  const dir = tempDir(t);
  const file = path.join(dir, 'photo.jpg');
  execFileSync('/usr/bin/sips', ['-s', 'format', 'jpeg', '-z', '300', '900', PHOTO, '--out', file], { stdio: 'ignore' });
  const broken = path.join(dir, 'broken.jpg');
  fs.writeFileSync(broken, 'not a photo');
  const jobs = [file, broken].map((one, i) => ({ file: one, out: path.join(dir, `${i}.jpg`) }));
  const settled = new Map(await run(450, jobs, { photo: true }));
  assert.deepStrictEqual(settled.get('photo.jpg'), { width: 900, height: 300 });
  assert.strictEqual(settled.get('broken.jpg'), false);
  const size = execFileSync('/usr/bin/sips', ['-g', 'pixelWidth', '-g', 'pixelHeight', jobs[0].out]).toString();
  assert.match(size, /pixelWidth: 450\s+pixelHeight: 150/);
});
