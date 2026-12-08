'use strict';

const fs = require('fs');
const path = require('path');

// Small JSON files the tasks keep or edit. A missing file reads as null and an
// empty one as {}; a file that is not JSON throws, so a caller never mistakes
// a damaged file for an empty one. Writing replaces the file in one step, so
// a reader never sees it half written.

function read(file) {
  let text;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch (err) {
    if (err.code === 'ENOENT') return null;
    throw err;
  }
  return text.trim() ? JSON.parse(text) : {};
}

function write(file, data, options = {}) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(temp, `${JSON.stringify(data, null, 2)}\n`, options.mode ? { mode: options.mode } : undefined);
  fs.renameSync(temp, file);
}

module.exports = { read, write };
