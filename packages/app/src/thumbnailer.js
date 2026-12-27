'use strict';

const { spawn } = require('child_process');
const readline = require('readline');
const { helper } = require('@turink/core/native/helpers');

// Draws thumbnails, and photos at the size of a window, with the native helper.
// jobs are { file, out }, and onDone(job, drawn) is called once for each as soon
// as it is settled, so a slow or unreadable file does not hold up the others.
// drawn is false for a file that could not be drawn; for a photo it is the
// photo's own { width, height }.
function draw(size, jobs, onDone, { photo = false, binary = helper('thumbnails').binary } = {}) {
  const left = new Set(jobs);
  const settle = (job, drawn) => {
    if (job && left.delete(job)) onDone(job, drawn);
  };
  const args = [...(photo ? ['--photo'] : []), String(size), ...jobs.flatMap((job) => [job.out, job.file])];
  const child = spawn(binary, args, { stdio: ['ignore', 'pipe', 'ignore'] });
  const lines = readline.createInterface({ input: child.stdout });
  lines.on('line', (line) => {
    const [, result, n, width, height] = /^(drawn|failed) (\d+)(?: (\d+) (\d+))?$/.exec(line) || [];
    if (!result) return;
    const own = width ? { width: Number(width), height: Number(height) } : true;
    settle(jobs[Number(n)], result === 'drawn' && own);
  });
  const end = () => {
    for (const job of [...left]) settle(job, false);
  };
  lines.on('close', end);
  child.on('error', end);
}

module.exports = { draw };
