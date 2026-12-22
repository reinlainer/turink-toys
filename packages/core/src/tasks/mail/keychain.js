'use strict';

const { spawnSync } = require('child_process');
const { isPort } = require('../../kernel/validate');

// The mail account lives in the login keychain as one generic password item.
// The account name is the item's account, the servers and the sending address
// sit in its comment and the password is the secret, shared by reading (IMAP)
// and sending (SMTP). Nothing about the account is written
// to a file. A person types it into the window; the password reaches the
// security tool on its standard input, so it never appears in a process's
// arguments, and no task or agent ever receives it.

const SERVICE = 'turink-toys.mail';
const LABEL = 'Turink Toys mail';

function security(args, options = {}) {
  return spawnSync('security', args, { encoding: 'utf8', ...options });
}

// `security` prints attributes either as a quoted string or, when they hold
// bytes outside ASCII, as hex followed by a quoted rendering. Both are read.
function attribute(text, name) {
  const match = new RegExp(`"${name}"<blob>=(?:0x([0-9A-Fa-f]+)\\s+"[^"\\n]*"|"([^"\\n]*)"|<NULL>)`).exec(text);
  if (!match) return null;
  if (match[1]) return Buffer.from(match[1], 'hex').toString('utf8');
  return match[2] ?? null;
}

// The comment holds "host:port" for reading, then " smtp=host:port" and
// " from=address" when sending is set up. Anything else is treated as a
// damaged item rather than guessed at.
const COMMENT = /^([A-Za-z0-9.-]+):(\d{1,5})(?: smtp=([A-Za-z0-9.-]+):(\d{1,5}) from=(\S+))?$/;

function parseItem(text) {
  const user = attribute(text, 'acct');
  const where = attribute(text, 'icmt');
  const match = where ? COMMENT.exec(where) : null;
  if (!user || !match) return null;
  const smtp = match[3] ? { server: match[3], port: Number(match[4]), from: match[5] } : null;
  return { user, server: match[1], port: Number(match[2]), smtp };
}

function comment({ server, port, smtp }) {
  const reading = `${server}:${Number(port)}`;
  return smtp ? `${reading} smtp=${smtp.server}:${Number(smtp.port)} from=${smtp.from}` : reading;
}

function isHost(value) {
  return typeof value === 'string' && /^[A-Za-z0-9](?:[A-Za-z0-9.-]{0,251}[A-Za-z0-9])?$/.test(value);
}

// The keychain tool prints a secret it cannot show as ASCII in hex, which
// would be indistinguishable from a password that looks like hex. IMAP
// passwords are ASCII in practice, so anything else is refused when entered.
function isPassword(value) {
  return typeof value === 'string' && value.length > 0 && /^[\x20-\x7e]+$/.test(value);
}

function isAddress(value) {
  return typeof value === 'string' && /^[^\s@<>",;()]+@[A-Za-z0-9](?:[A-Za-z0-9.-]*[A-Za-z0-9])?$/.test(value);
}

function isUser(value) {
  return typeof value === 'string' && value.length > 0 && !/[\x00-\x1f\x7f]/.test(value);
}

// One argument of a line `security -i` reads: double quoted, with backslash
// and the quote escaped.
function quote(value) {
  return `"${String(value).replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
}

// The stored account without its password, for the window to show what is set.
function describe() {
  const meta = security(['find-generic-password', '-s', SERVICE]);
  if (meta.status !== 0) return null;
  return parseItem(meta.stdout) || { damaged: true };
}

// Returns the account with its password, or null when none is stored.
function read() {
  const account = describe();
  if (!account || account.damaged) return account;
  const secret = security(['find-generic-password', '-s', SERVICE, '-w']);
  if (secret.status !== 0) return { damaged: true };
  return { ...account, password: secret.stdout.replace(/\n$/, '') };
}

function exists() {
  return security(['find-generic-password', '-s', SERVICE]).status === 0;
}

function remove() {
  let removed = 0;
  // More than one item can exist if the account name changed, so every item
  // under the service goes.
  while (security(['delete-generic-password', '-s', SERVICE]).status === 0) removed += 1;
  return removed;
}

// The first field of an account that cannot be stored, as { field, code }
// with the field named as the window's form names it, or null when every
// field is acceptable. `smtp` is { server, port, from } or null.
function check({ server, port, user, password, smtp = null }) {
  if (!isHost(server)) return { field: 'server', code: 'BAD_SERVER' };
  if (!isPort(port)) return { field: 'port', code: 'BAD_PORT' };
  if (!isUser(user)) return { field: 'user', code: 'BAD_USER' };
  if (!isPassword(password)) return { field: 'password', code: 'BAD_PASSWORD' };
  if (smtp && !isHost(smtp.server)) return { field: 'smtpServer', code: 'BAD_SERVER' };
  if (smtp && !isPort(smtp.port)) return { field: 'smtpPort', code: 'BAD_PORT' };
  if (smtp && !isAddress(smtp.from)) return { field: 'from', code: 'BAD_FROM' };
  return null;
}

// Replaces whatever is stored with this account. Returns true when written.
function save(account) {
  const problem = check(account);
  if (problem) throw new Error(`${problem.field} is not acceptable (${problem.code})`);
  const { server, port, user, password, smtp = null } = account;
  remove();
  const line = [
    'add-generic-password',
    '-s', quote(SERVICE),
    '-a', quote(user),
    '-l', quote(LABEL),
    '-j', quote(comment({ server, port, smtp })),
    '-w', quote(password),
  ].join(' ');
  const result = security(['-i'], { input: line + '\n' });
  return result.status === 0 && exists();
}

module.exports = { read, describe, remove, save, check, parseItem, comment, security, quote, isHost, isPort, isUser, isPassword, isAddress };
