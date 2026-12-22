'use strict';

const crypto = require('crypto');
const { security, quote, isHost } = require('../mail/keychain');
const { isPort } = require('../../kernel/validate');
const settings = require('../../kernel/settings');

// The mail accounts Claude's sign-in mail arrives in, and which Claude each one
// belongs to. The accounts sit in one keychain item of their own, apart from
// the account the mail tasks use. The settings only say which Claude points at
// which account, so no address is written to a file, and one address can serve
// several Claudes. An account no Claude points at any longer is deleted.
//
// The secret travels to the keychain tool on its standard input and is never
// part of a process's arguments. No task returns anything from here.

const SERVICE = 'turink-toys.claude-mail';
const ITEM = 'accounts';
const LABEL = 'Turink Toys Claude sign-in mail';
const LINKS = 'claude.mail';
const LEFT = 'claude.mailLeft'; // accounts still to be deleted

// tls connects encrypted from the start, starttls insists on switching to
// encryption, none sends the password as it is.
const SECURITY = ['tls', 'starttls', 'none'];

// The keychain tool reads commands in lines of at most 4096 bytes and would
// take the rest of a longer one for another command.
const LINE_LIMIT = 4000;

// Kept as a property so tests can stand in for the keychain.
const io = { security };

// Every account with its password, or null when the keychain does not give the
// item out. Contents that are not a list hold nothing to keep.
function read() {
  const found = io.security(['find-generic-password', '-s', SERVICE, '-a', ITEM, '-w']);
  // 44 is the keychain's "no such item".
  if (found.status === 44) return [];
  if (found.status !== 0) return null;
  try {
    const list = JSON.parse(Buffer.from(found.stdout.trim(), 'base64').toString('utf8'));
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

// Replaces the item in one step and reads it back, so a failed write is noticed
// and leaves the previous accounts.
function write(list) {
  const secret = Buffer.from(JSON.stringify(list), 'utf8').toString('base64');
  const line = ['add-generic-password', '-U', '-s', quote(SERVICE), '-a', quote(ITEM), '-l', quote(LABEL), '-w', quote(secret)].join(' ');
  if (line.length > LINE_LIMIT) return { ok: false, code: 'TOO_MANY' };
  const outcome = io.security(['-i'], { input: `${line}\n` });
  return outcome.status === 0 && JSON.stringify(read()) === JSON.stringify(list) ? { ok: true } : { ok: false, code: 'NOT_SAVED' };
}

// What a sign-in mail can be sent to. The keychain tool is given it encoded, so
// only its shape matters.
function isAddress(value) {
  return typeof value === 'string' && /^[^\s@\u0000-\u001f\u007f]+@[^\s@.]+(\.[^\s@.]+)+$/.test(value);
}

// The first field that cannot be stored, as { field, code }, or null.
function check({ user, password, server, port, security: mode }) {
  if (!isAddress(user)) return { field: 'email', code: 'BAD_USER' };
  if (typeof password !== 'string' || !password || /[\u0000-\u001f\u007f]/.test(password)) return { field: 'password', code: 'BAD_PASSWORD' };
  if (!isHost(server)) return { field: 'server', code: 'BAD_SERVER' };
  if (!isPort(port)) return { field: 'port', code: 'BAD_PORT' };
  if (!SECURITY.includes(mode)) return { field: 'security', code: 'BAD_SECURITY' };
  return null;
}

const sameUser = (a, b) => a.toLowerCase() === b.toLowerCase();

// Adds an account or replaces the one with the same address. The answer to a
// success carries its id.
function save({ user, password, server, port, security: mode }) {
  const accounts = read();
  if (!accounts) return { ok: false, code: 'NOT_SAVED' };
  const at = accounts.findIndex((item) => sameUser(item.user, user));
  const entry = { id: at < 0 ? crypto.randomUUID() : accounts[at].id, user, password, server, port: Number(port), security: mode };
  if (at < 0) accounts.push(entry);
  else accounts[at] = entry;
  const outcome = write(accounts);
  return outcome.ok ? { ok: true, id: entry.id } : outcome;
}

// Claude id -> account id.
function links() {
  return settings.get(LINKS, {});
}

// Points a Claude at an account, or at none, and deletes the account it leaves
// when no other Claude uses that one.
function link(claude, account = null) {
  const now = links();
  const before = now[claude] || null;
  if (before === account) return;
  if (account) now[claude] = account;
  else delete now[claude];
  settings.set(LINKS, now);
  if (before) drop(before);
}

// Deletes an account unless a Claude points at it. While the keychain is locked
// the account is only noted, for prune to delete later.
function drop(id) {
  const noted = settings.get(LEFT, []);
  const used = Object.values(links()).includes(id);
  const accounts = used ? null : read();
  const kept = accounts?.filter((item) => item.id !== id);
  const done = used || (accounts && (kept.length === accounts.length || write(kept).ok));
  if (Boolean(done) === noted.includes(id)) settings.set(LEFT, done ? noted.filter((item) => item !== id) : [...noted, id]);
}

// Takes the addresses away from Claudes that are gone, such as one another
// build removed without knowing that it had one.
function prune(claudes) {
  for (const id of Object.keys(links())) if (!claudes.some((item) => item.id === id)) link(id);
  for (const id of settings.get(LEFT, [])) drop(id);
}

// An earlier build kept the accounts without saying whose they were. A single
// one, beside a single Claude that was added, can only be that Claude's.
function adopt(claudes) {
  if (settings.get(LINKS, null)) return;
  const accounts = read();
  if (!accounts) return; // Locked; the next start asks again.
  settings.set(LINKS, accounts.length === 1 && claudes.length === 1 ? { [claudes[0].id]: accounts[0].id } : {});
}

module.exports = { read, isAddress, check, save, sameUser, links, link, drop, prune, adopt, io };
