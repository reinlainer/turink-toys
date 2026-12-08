'use strict';

const { defineTask } = require('../../kernel/manifest');
const { register } = require('../../kernel/registry');
const keychain = require('./keychain');
const cursor = require('./cursor');
const { presentStatus } = require('./present');

register(
  defineTask({
    id: 'mail.status',
    title: 'Mail reading status',
    summary: 'Report whether a mail account is stored, whether it can send, and how far each mailbox has been read',
    whenToUse:
      'Checking before mail.fetch or mail.send whether a person has entered the mail account, whether sending is set up, and where reading will continue. Does not contact the server and never shows the server, account or password.',
    risk: 'read',
    cost: 'instant',
    idempotent: true,
    mcp: true,
    errors: [],
    input: { type: 'object', properties: {} },
    output: {
      type: 'object',
      properties: {
        configured: { type: 'boolean', description: 'Whether an account is stored in the keychain.' },
        canSend: { type: 'boolean', description: 'Whether sending (SMTP) is set up for that account.' },
        mailboxes: {
          type: 'array',
          description: 'Committed reading points: mailbox, uidValidity, uid, date of that message and committedAt.',
        },
      },
    },
    examples: [{ description: 'Check the account and reading points', command: 'turink-toys mail.status --json' }],
    present: presentStatus,

    async execute() {
      const stored = keychain.describe();
      const usable = Boolean(stored && !stored.damaged);
      return { configured: usable, canSend: usable && Boolean(stored.smtp), mailboxes: cursor.all() };
    },
  })
);
