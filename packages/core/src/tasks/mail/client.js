'use strict';

const { fail } = require('../../kernel/errors');
const { REENTER } = require('./account');

// Reading only. The mailbox is opened with EXAMINE, which the server treats as
// read-only, and messages are fetched with BODY.PEEK, which leaves the \Seen
// flag alone. No command that changes a mailbox is ever sent.
//
// The mail libraries are required where they are used: they are large, and
// every command and the window load this module through the task list.

const TEXT_LIMIT = 20000;

function connect(account, options = {}) {
  const { ImapFlow } = require('imapflow');
  const client = new ImapFlow({
    host: account.server,
    port: account.port,
    // The server this was built for offers neither TLS nor STARTTLS, so the
    // connection is plain by decision rather than by fallback.
    secure: false,
    doSTARTTLS: false,
    auth: { user: account.user, pass: account.password },
    logger: false,
    disableAutoIdle: true,
    connectionTimeout: options.timeout || 20000,
    greetingTimeout: options.timeout || 20000,
  });
  // A dropped connection is reported by the call that was waiting on it. The
  // event would otherwise surface as an unhandled error.
  client.on('error', () => {});
  return client;
}

// Error codes that mean the server could not be reached, from the IMAP and
// the SMTP library alike.
const NETWORK = ['ECONNREFUSED', 'ENOTFOUND', 'ETIMEDOUT', 'EHOSTUNREACH', 'ENETUNREACH', 'ECONNRESET', 'EAI_AGAIN', 'ECONNECTION', 'ESOCKET', 'EDNS'];

function unreachable(err) {
  const code = err && (err.code || err.cause?.code);
  return NETWORK.includes(code) || /timeout/i.test(err?.message || '');
}

function explain(err) {
  if (err && err.authenticationFailed) {
    fail('MAIL_LOGIN_FAILED', 'The mail server refused the account or password.', { hint: REENTER });
  }
  const code = err && (err.code || err.cause?.code);
  if (unreachable(err)) {
    fail('MAIL_CONNECT_FAILED', `Could not reach the mail server (${code || 'timeout'}).`, {
      hint: 'Check that this Mac is on a network that reaches the server, then run the command again.',
      retryable: true,
    });
  }
  throw err;
}

async function open(account, options) {
  const client = connect(account, options);
  try {
    await client.connect();
  } catch (err) {
    explain(err);
  }
  return client;
}

// Logs in and out again, to tell a person at setup whether what they typed works.
async function verify(account, options) {
  const client = await open(account, options);
  await client.logout().catch(() => {});
  return true;
}

function addresses(field) {
  if (!field) return [];
  const list = Array.isArray(field) ? field.flatMap((f) => f.value || []) : field.value || [];
  return list.map((a) => ({ name: a.name || null, address: a.address || null }));
}

// One message in the shape the tasks return. Missing fields stay null so a
// caller can tell an empty subject from one that was never sent.
async function parseMessage(source, meta = {}) {
  const { simpleParser } = require('mailparser');
  const parsed = await simpleParser(source, { skipImageLinks: true });
  // Many mail clients send only HTML, and a caller reading for content needs
  // the words either way.
  const full = parsed.text ?? (parsed.html ? require('html-to-text').convert(parsed.html, { wordwrap: false, selectors: [{ selector: 'img', format: 'skip' }] }) : null);
  const truncated = full !== null && full.length > TEXT_LIMIT;
  const sent = parsed.date instanceof Date && !Number.isNaN(parsed.date.getTime()) ? parsed.date : null;
  return {
    uid: meta.uid ?? null,
    messageId: parsed.messageId || null,
    date: (sent || meta.internalDate || null)?.toISOString?.() ?? null,
    receivedAt: meta.internalDate ? meta.internalDate.toISOString() : null,
    from: addresses(parsed.from),
    to: addresses(parsed.to),
    cc: addresses(parsed.cc),
    subject: parsed.subject ?? null,
    text: truncated ? full.slice(0, TEXT_LIMIT) : full,
    truncated,
    attachments: (parsed.attachments || []).map((a) => ({
      name: a.filename || null,
      type: a.contentType || null,
      size: a.size ?? null,
      inline: a.contentDisposition === 'inline',
    })),
  };
}

function dayOf(date) {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
}

// Reads the next messages of one mailbox. With a point whose UIDVALIDITY still
// matches, it continues after that UID. Otherwise it searches by date: from
// `since`, or from the point's date when the server renumbered the mailbox, in
// which case messages at or before that date are dropped.
async function readBatch(client, { mailbox, point, since, limit }) {
  let lock;
  try {
    lock = await client.getMailboxLock(mailbox, { readOnly: true });
  } catch (err) {
    if (err && (err.mailboxMissing || /NONEXISTENT|not exist|unknown mailbox/i.test(`${err.serverResponseCode || ''} ${err.responseText || err.message || ''}`))) {
      fail('MAIL_MAILBOX_MISSING', `The mailbox "${mailbox}" does not exist on the server.`, {
        hint: 'Leave --mailbox out to read the inbox.',
      });
    }
    explain(err);
  }
  try {
    const uidValidity = String(client.mailbox.uidValidity);
    const continuing = point && !since && String(point.uidValidity) === uidValidity;
    const renumbered = point && !since && !continuing;
    let after = null;
    let uids;

    if (continuing) {
      uids = (await client.search({ uid: `${point.uid + 1}:*` }, { uid: true })) || [];
      uids = uids.filter((uid) => uid > point.uid);
    } else {
      const from = renumbered ? new Date(point.date) : since;
      if (renumbered) after = from;
      uids = (await client.search({ since: dayOf(from) }, { uid: true })) || [];
    }
    uids.sort((a, b) => a - b);
    const take = uids.slice(0, limit);

    const messages = [];
    if (take.length > 0) {
      for await (const msg of client.fetch(take.join(','), { uid: true, internalDate: true, source: true }, { uid: true })) {
        messages.push(await parseMessage(msg.source, { uid: msg.uid, internalDate: msg.internalDate }));
      }
    }
    messages.sort((a, b) => a.uid - b.uid);
    const kept = after ? messages.filter((m) => new Date(m.receivedAt || m.date) > after) : messages;

    return {
      uidValidity,
      start: continuing ? 'point' : renumbered ? 'renumbered' : 'date',
      messages: kept,
      remaining: uids.length - take.length,
      last: messages.length > 0 ? messages[messages.length - 1] : null,
    };
  } finally {
    lock.release();
  }
}

module.exports = { unreachable, open, verify, readBatch, parseMessage, TEXT_LIMIT };
