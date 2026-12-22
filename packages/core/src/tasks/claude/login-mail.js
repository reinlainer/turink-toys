'use strict';

const client = require('../mail/client');

// Finds Claude's sign-in link in one mailbox. The mailbox is opened with
// EXAMINE and read with BODY.PEEK, so nothing is marked as read.
//
// The mail comes from an address under mail.anthropic.com that changes with
// every mail, its subject follows the person's language, and its button leads
// to https://claude.ai/magic-link#<a>:<b>. Claude sends other mail from the same
// domain, such as the notice about a new device, so only that link makes a mail
// a sign-in mail.
//
// The link goes to the Claude it signs in and nowhere else. This module logs
// nothing and its errors never carry text from a message.

// A link stops working ten minutes after it was mailed.
const VALID_MS = 10 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const NEWEST = 100;
const MAX_MESSAGES = 5;
const MAX_BYTES = 2 * 1024 * 1024;

const DOMAINS = ['anthropic.com', 'claude.ai', 'claude.com'];
const URL_PATTERN = /\bhttps:\/\/[^\s<>"'\])]+/gi;

function isClaudeHost(host) {
  const name = String(host || '').toLowerCase();
  return DOMAINS.some((domain) => name === domain || name.endsWith(`.${domain}`));
}

// The one kind of link the Claude app takes over to sign in. A mail asked for in
// the app carries ?client=... before the #, one asked for elsewhere does not.
function isSignInLink(text) {
  let url;
  try {
    url = new URL(text);
  } catch {
    return false;
  }
  return (
    url.protocol === 'https:' &&
    url.host === 'claude.ai' &&
    url.pathname === '/magic-link' &&
    !url.username &&
    /^#[^:]+:[^:]+$/.test(url.hash)
  );
}

// Anyone can mail a link that signs in to an account of their own. When the
// second part of a link is an address in base64, it has to be the one the mail
// was asked for with, give or take a +tag; any other content says nothing.
function isForAnother(link, user) {
  let part = new URL(link).hash.split(':')[1];
  try {
    part = decodeURIComponent(part);
  } catch {
    // Not encoded that way.
  }
  const address = Buffer.from(part, 'base64').toString('utf8');
  const plain = (text) => text.toLowerCase().replace(/\+[^@]*@/, '@');
  return /^[^\s@\ufffd]+@[^\s@\ufffd]+$/.test(address) && plain(address) !== plain(user);
}

function addressesIn(html) {
  const { convert } = require('html-to-text');
  const found = [];
  convert(html, {
    formatters: { collect: (node) => found.push(node.attribs?.href || '') },
    selectors: [{ selector: 'a', format: 'collect' }],
  });
  return found;
}

function linkIn({ text, html }) {
  const plain = String(text || '').match(URL_PATTERN) || [];
  return [...(html ? addressesIn(html) : []), ...plain.map((url) => url.replace(/[.,;!?]+$/, ''))].find(isSignInLink) || null;
}

function parse(source) {
  const { simpleParser } = require('mailparser');
  return simpleParser(source, { skipImageLinks: true, skipHtmlToText: true, skipTextToHtml: true, skipTextLinks: true });
}

// Unread mail recent enough for its link to work. Searching goes by whole days
// in the server's own time zone, so it starts a day early and the exact arrival
// time decides.
async function recentUnread(imap, now) {
  const uids = (await imap.search({ seen: false, since: new Date(now - DAY_MS) }, { uid: true })) || [];
  const newest = uids.sort((a, b) => b - a).slice(0, NEWEST);
  const recent = [];
  if (newest.length === 0) return recent;
  for await (const item of imap.fetch(newest.join(','), { uid: true, internalDate: true, size: true, headers: ['from'] }, { uid: true })) {
    const received = new Date(item.internalDate).getTime();
    if (received >= now - VALID_MS && item.size <= MAX_BYTES) recent.push({ uid: item.uid, received, headers: item.headers });
  }
  return recent.sort((a, b) => b.received - a.received || b.uid - a.uid);
}

// { mail, other, uidNext }: the newest sign-in mail as { uid, received, link }, or
// null; when one for another address was passed over, the time it arrived; and
// the number the next mail to arrive will get at the least.
async function check(account, { now = Date.now(), ...options } = {}) {
  const imap = await client.open(account, options);
  try {
    const lock = await imap.getMailboxLock('INBOX', { readOnly: true });
    try {
      const { uidNext } = imap.mailbox;
      let read = 0;
      let other = null;
      for (const { uid, received, headers } of await recentUnread(imap, now)) {
        const from = (await parse(headers)).from?.value?.[0]?.address || '';
        if (!isClaudeHost(from.split('@').pop())) continue;
        if (++read > MAX_MESSAGES) break;
        const whole = await imap.fetchOne(String(uid), { uid: true, source: true }, { uid: true });
        const link = whole && whole.source ? linkIn(await parse(whole.source)) : null;
        if (!link) continue;
        if (!isForAnother(link, account.user)) return { mail: { uid, received, link }, other, uidNext };
        other ??= received;
      }
      return { mail: null, other, uidNext };
    } finally {
      lock.release();
    }
  } finally {
    await imap.logout().catch(() => {});
  }
}

module.exports = { check, isSignInLink, isClaudeHost, VALID_MS };
