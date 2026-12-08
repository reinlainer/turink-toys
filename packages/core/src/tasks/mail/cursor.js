'use strict';

const path = require('path');
const { dirs } = require('../../kernel/paths');
const jsonFile = require('../../kernel/json-file');

// How far each mailbox has been read. A point is the last message a caller
// finished with: the mailbox's UIDVALIDITY, that message's UID and its date.
// The date is what lets reading resume if the server renumbers the mailbox.

const FILE = path.join(dirs.state, 'mail.json');

function load(file = FILE) {
  try {
    const data = jsonFile.read(file);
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
  jsonFile.write(file, data);
  return { previous, current: data.mailboxes[mailbox] };
}

function all(file = FILE) {
  return Object.entries(load(file).mailboxes).map(([mailbox, point]) => ({ mailbox, ...point }));
}

module.exports = { FILE, get, set, all };
