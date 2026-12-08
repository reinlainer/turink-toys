'use strict';

const fs = require('fs');
const path = require('path');
const { dirs } = require('../../kernel/paths');

// How far each mailbox has been read. A point is the last message a caller
// finished with: the mailbox's UIDVALIDITY, that message's UID and its date.
// The date is what lets reading resume if the server renumbers the mailbox.

const FILE = path.join(dirs.state, 'mail.json');

function load(file = FILE) {
  try {
    const data = JSON.parse(fs.readFileSync(file, 'utf8'));
    return data && typeof data.mailboxes === 'object' && data.mailboxes ? data : { mailboxes: {} };
  } catch {
    return { mailboxes: {} };
  }
}

function get(mailbox, file = FILE) {
  return load(file).mailboxes[mailbox] || null;
}

function set(mailbox, point, file = FILE) {
  const data = load(file);
  const previous = data.mailboxes[mailbox] || null;
  data.mailboxes[mailbox] = { ...point, committedAt: new Date().toISOString() };
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(temp, JSON.stringify(data, null, 2));
  fs.renameSync(temp, file);
  return { previous, current: data.mailboxes[mailbox] };
}

function all(file = FILE) {
  return Object.entries(load(file).mailboxes).map(([mailbox, point]) => ({ mailbox, ...point }));
}

module.exports = { FILE, get, set, all };
