'use strict';

const { defineTask } = require('../../kernel/manifest');
const { register } = require('../../kernel/registry');
const { fail } = require('../../kernel/errors');
const account = require('./account');
const client = require('./client');
const cursor = require('./cursor');
const { presentFetch } = require('./present');

function parseDay(value) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value || '');
  const date = match ? new Date(Date.UTC(+match[1], +match[2] - 1, +match[3])) : null;
  if (!date || date.toISOString().slice(0, 10) !== value) {
    fail('INVALID_INPUT', `"since" must be a date written as YYYY-MM-DD, received "${value}".`);
  }
  return date;
}

register(
  defineTask({
    id: 'mail.fetch',
    title: 'Read mail',
    summary: 'Read the next messages of a mailbox without changing anything on the server',
    whenToUse:
      'Reading new company mail. Continues after the point the last mail.commit recorded; the first time, pass --since. Returns at most --limit messages oldest first, with sender, recipients, subject, plain text body and the list of attachments (index, name, type and size only; mail.attachment saves one). Opens the mailbox read-only and leaves read marks untouched. Nothing is recorded until mail.commit is called with "next", so calling again before that returns the same messages.',
    risk: 'read',
    cost: 'proportional',
    idempotent: true,
    mcp: true,
    private: true,
    errors: ['MAIL_NOT_CONFIGURED', 'MAIL_LOGIN_FAILED', 'MAIL_CONNECT_FAILED', 'MAIL_MAILBOX_MISSING', 'MAIL_NO_START'],
    input: {
      type: 'object',
      properties: {
        since: {
          type: 'string',
          label: 'Read from',
          description: 'Read messages received on or after this date (YYYY-MM-DD) instead of continuing from the recorded point. Required the first time.',
        },
        limit: {
          type: 'integer',
          label: 'Messages per call',
          description: 'Largest number of messages to return in one call.',
          default: 20,
          minimum: 1,
          maximum: 100,
        },
        mailbox: {
          type: 'string',
          label: 'Mailbox',
          description: 'Mailbox to read.',
          default: 'INBOX',
        },
      },
    },
    output: {
      type: 'object',
      properties: {
        mailbox: { type: 'string', description: 'Mailbox read.' },
        start: { type: 'string', description: 'point (continued after the recorded point), date (from --since) or renumbered (the server renumbered the mailbox, so reading resumed from the recorded date).' },
        messages: { type: 'array', description: 'uid, messageId, date, receivedAt, from, to, cc, subject, text, truncated and attachments of each message, oldest first.' },
        remaining: { type: 'integer', description: 'Messages left after this batch.' },
        next: { type: 'object', description: 'Pass these fields to mail.commit once the messages are handled. Null when nothing was read.' },
      },
    },
    examples: [
      { description: 'First read, from 1 November', command: 'turink-toys mail.fetch --since 2026-11-01 --json' },
      { description: 'Continue after the recorded point', command: 'turink-toys mail.fetch --json' },
    ],
    present: presentFetch,

    async execute(run, input) {
      const point = cursor.get(input.mailbox);
      const since = input.since ? parseDay(input.since) : null;
      if (!since && !point) {
        fail('MAIL_NO_START', `Nothing has been read from "${input.mailbox}" yet, so there is no point to continue from.`, {
          hint: 'Pass --since YYYY-MM-DD for the first read.',
        });
      }
      const stored = account.require();
      const imap = await client.open(stored);
      try {
        const batch = await client.readBatch(imap, { mailbox: input.mailbox, point, since, limit: input.limit });
        return {
          mailbox: input.mailbox,
          start: batch.start,
          messages: batch.messages,
          remaining: batch.remaining,
          next: batch.last
            ? { mailbox: input.mailbox, uidValidity: batch.uidValidity, uid: batch.last.uid, date: batch.last.receivedAt || batch.last.date }
            : null,
        };
      } finally {
        await imap.logout().catch(() => {});
      }
    },
  })
);
