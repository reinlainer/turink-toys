'use strict';

const { defineTask } = require('../../kernel/manifest');
const { register } = require('../../kernel/registry');
const { fail } = require('../../kernel/errors');
const cursor = require('./cursor');
const { presentCommit } = require('./present');

register(
  defineTask({
    id: 'mail.commit',
    title: 'Record mail read point',
    summary: 'Record that the messages a mail.fetch returned have been handled',
    whenToUse:
      'After the messages of a mail.fetch are handled, pass the fields of its "next" here so the following mail.fetch continues after them. Writes only this tool\'s own record on this Mac; the mail server is not contacted.',
    risk: 'mutate',
    cost: 'instant',
    idempotent: true,
    mcp: true,
    preference: true,
    errors: [],
    input: {
      type: 'object',
      required: ['uidValidity', 'uid', 'date'],
      properties: {
        mailbox: { type: 'string', label: 'Mailbox', description: 'Mailbox the messages came from, as in "next".', default: 'INBOX' },
        uidValidity: { type: 'string', label: 'Mailbox numbering', description: 'The uidValidity from "next".' },
        uid: { type: 'integer', label: 'Last message', description: 'The uid from "next".', minimum: 1 },
        date: { type: 'string', label: 'Date of the last message', description: 'The date from "next".' },
      },
    },
    output: {
      type: 'object',
      properties: {
        mailbox: { type: 'string', description: 'Mailbox recorded.' },
        previous: { type: 'object', description: 'The point recorded before, or null.' },
        current: { type: 'object', description: 'The point now recorded.' },
      },
    },
    examples: [
      {
        description: 'Record the point a mail.fetch returned',
        command: 'turink-toys mail.commit --uid-validity 1700000000 --uid 4821 --date 2026-11-30T09:12:00.000Z --json',
      },
    ],
    present: presentCommit,

    async execute(run, input) {
      if (!/^\d+$/.test(String(input.uidValidity))) {
        fail('INVALID_INPUT', `"uidValidity" must be the number mail.fetch returned, received "${input.uidValidity}".`);
      }
      if (Number.isNaN(new Date(input.date).getTime())) {
        fail('INVALID_INPUT', `"date" must be the date mail.fetch returned, received "${input.date}".`);
      }
      const { previous, current } = cursor.set(input.mailbox, {
        uidValidity: String(input.uidValidity),
        uid: input.uid,
        date: new Date(input.date).toISOString(),
      });
      return { mailbox: input.mailbox, previous, current };
    },
  })
);
