'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { fail } = require('../../kernel/errors');
const { HOME } = require('../../kernel/paths');

// Where an attachment lands when the caller names no folder. It is a hand-off
// file that the caller moves on, so it goes to the person's own temporary
// folder, which only they can read and which macOS clears of old files.
function defaultFolder() {
  return path.join(os.tmpdir(), 'turink-toys-mail');
}

function within(target, root) {
  return target === root || target.startsWith(root + path.sep);
}

// A sender chooses the attachment name, and an agent chooses the folder, so
// neither may steer a file outside the home directory or the temporary
// folders.
function allowedRoots() {
  const roots = [HOME, os.tmpdir(), '/tmp', '/private/tmp', '/private/var/folders'];
  return roots.map((root) => {
    try {
      return fs.realpathSync(root);
    } catch {
      return path.resolve(root);
    }
  });
}

function resolveFolder(requested) {
  const folder = path.resolve(requested ? requested.replace(/^~(?=$|\/)/, HOME) : defaultFolder());
  // The nearest existing parent is resolved through links, so a link inside
  // the home directory cannot carry the file elsewhere.
  let existing = folder;
  while (!fs.existsSync(existing)) existing = path.dirname(existing);
  const real = path.join(fs.realpathSync(existing), path.relative(existing, folder));
  if (!allowedRoots().some((root) => within(real, root))) {
    fail('OUTSIDE_HOME', `Refusing to save outside the home directory and the temporary folders: ${real}`, {
      hint: 'Leave --output out to save to the temporary folder, or name a folder under the home directory.',
    });
  }
  if (fs.existsSync(real) && !fs.statSync(real).isDirectory()) {
    fail('INVALID_INPUT', `"${real}" is not a folder.`, { hint: 'Name a folder for --output, not a file.' });
  }
  fs.mkdirSync(real, { recursive: true, mode: 0o700 });
  return real;
}

const MAX_NAME_BYTES = 255;

function cutToBytes(text, bytes) {
  let out = '';
  for (const ch of text) {
    if (Buffer.byteLength(out + ch) > bytes) break;
    out += ch;
  }
  return out;
}

// The file name an attachment is saved under: its last path component only,
// with colons (shown as slashes in Finder) and control characters replaced,
// no leading dot (so it is neither hidden nor "..") and at most 255 bytes,
// keeping the extension.
function safeName(name, index) {
  let base = String(name || '').normalize('NFC');
  base = base.split(/[/\\]/).pop();
  base = base.replace(/[\u0000-\u001f\u007f:]/g, '_').trim();
  base = base.replace(/^\.+/, '').trim();
  if (!base) base = `attachment-${index}`;
  if (Buffer.byteLength(base) > MAX_NAME_BYTES) {
    const ext = path.extname(base);
    const keep = Buffer.byteLength(ext) < 32 ? ext : '';
    base = cutToBytes(base.slice(0, base.length - keep.length), MAX_NAME_BYTES - Buffer.byteLength(keep)) + keep;
  }
  return base;
}

// Writes a new file next to any that already carry the name, as "name-2.pdf"
// and so on, so nothing is ever overwritten. The file is created exclusively,
// which also holds when two calls race for the same name.
function writeNew(folder, name, content) {
  const ext = path.extname(name);
  const stem = name.slice(0, name.length - ext.length);
  for (let n = 1; n < 1000; n += 1) {
    let candidate = n === 1 ? name : `${stem}-${n}${ext}`;
    if (Buffer.byteLength(candidate) > MAX_NAME_BYTES) {
      const suffix = `-${n}${ext}`;
      candidate = cutToBytes(stem, MAX_NAME_BYTES - Buffer.byteLength(suffix)) + suffix;
    }
    const target = path.join(folder, candidate);
    try {
      fs.writeFileSync(target, content, { flag: 'wx', mode: 0o600 });
      return target;
    } catch (err) {
      if (err.code !== 'EEXIST') throw err;
    }
  }
  fail('DEST_EXISTS', `Cannot find a free name for "${name}" in "${folder}".`, {
    hint: 'Pass --output with another folder.',
  });
}

module.exports = { defaultFolder, resolveFolder, safeName, writeNew };
