'use strict';

const nodemailer = require('nodemailer');
const MailComposer = require('nodemailer/lib/mail-composer');
const { fail } = require('../../kernel/errors');
const client = require('./client');

// Sending goes out over SMTP with the same account and password as reading.
// STARTTLS is used when the server offers it; the server this was built for
// does not, so the account and the message then travel in plain text, as the
// window says. A copy of each sent message is added to the Sent mailbox so it
// shows up there as it would from any mail program.

const NETWORK = ['ECONNREFUSED', 'ENOTFOUND', 'ETIMEDOUT', 'EHOSTUNREACH', 'ENETUNREACH', 'ECONNRESET', 'EAI_AGAIN', 'ECONNECTION', 'ESOCKET', 'EDNS'];

function transport(account, options = {}) {
  const timeout = options.timeout || 20000;
  return nodemailer.createTransport({
    host: account.smtp.server,
    port: account.smtp.port,
    secure: false,
    auth: { user: account.user, pass: account.password },
    connectionTimeout: timeout,
    greetingTimeout: timeout,
    socketTimeout: timeout * 3,
    logger: false,
  });
}

function explain(err) {
  if (err && (err.code === 'EAUTH' || err.responseCode === 535)) {
    fail('MAIL_LOGIN_FAILED', 'The mail server refused the account or password for sending.', {
      hint: 'A person has to enter the account again on the MCP screen of the Turink Toys window.',
    });
  }
  if (err && (NETWORK.includes(err.code) || /timeout/i.test(err.message || ''))) {
    fail('MAIL_CONNECT_FAILED', `Could not reach the sending server (${err.code || 'timeout'}).`, {
      hint: 'Check that this Mac is on a network that reaches the server, then run the command again.',
      retryable: true,
    });
  }
  if (err && err.responseCode) {
    fail('MAIL_SEND_REFUSED', `The sending server refused the message: ${String(err.response || err.message).trim()}`, {
      hint: 'Check the recipients. Nothing was sent.',
    });
  }
  throw err;
}

// Logs in and out again, to tell a person at setup whether what they typed works.
async function verify(account, options) {
  const smtp = transport(account, options);
  try {
    await smtp.verify();
    return true;
  } catch (err) {
    explain(err);
  } finally {
    smtp.close();
  }
}

// The message as it goes out, built once so the copy kept in Sent is exactly
// what the recipients receive.
function compose(account, message) {
  const mail = new MailComposer({
    from: account.smtp.from,
    to: message.to,
    cc: message.cc && message.cc.length > 0 ? message.cc : undefined,
    subject: message.subject,
    text: message.text,
    inReplyTo: message.inReplyTo || undefined,
    references: message.inReplyTo || undefined,
    textEncoding: 'base64',
  });
  return new Promise((resolve, reject) => {
    mail.compile().build((err, raw) => (err ? reject(err) : resolve(raw)));
  });
}

async function keepCopy(account, raw, options) {
  const imap = await client.open(account, options);
  try {
    const folders = await imap.list();
    const sent = folders.find((f) => f.specialUse === '\\Sent');
    if (!sent) return null;
    await imap.append(sent.path, raw, ['\\Seen']);
    return sent.path;
  } finally {
    await imap.logout().catch(() => {});
  }
}

// Sends one message. Returns who the server accepted, who it refused and
// where the copy went (null when no Sent mailbox was found or the copy failed;
// the message itself is out either way).
async function send(account, message, options = {}) {
  const raw = await compose(account, message);
  const recipients = [...message.to, ...(message.cc || [])];
  const smtp = transport(account, options);
  let info;
  try {
    info = await smtp.sendMail({ envelope: { from: account.smtp.from, to: recipients }, raw });
  } catch (err) {
    explain(err);
  } finally {
    smtp.close();
  }
  let sentCopy = null;
  let copyError = null;
  try {
    sentCopy = await keepCopy(account, raw, options);
  } catch (err) {
    copyError = err.message;
  }
  return { messageId: info.messageId || null, accepted: info.accepted || [], rejected: info.rejected || [], sentCopy, copyError };
}

module.exports = { verify, send, compose };
