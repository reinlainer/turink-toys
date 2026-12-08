'use strict';

const { defineTask } = require('../../kernel/manifest');
const { register } = require('../../kernel/registry');
const { fail } = require('../../kernel/errors');
const account = require('./account');
const keychain = require('./keychain');
const smtp = require('./smtp');
const { presentSend } = require('./present');

function addressList(name, list) {
  for (const address of list) {
    if (!keychain.isAddress(address)) {
      fail('INVALID_INPUT', `"${name}" must hold plain e-mail addresses such as name@example.com, received "${address}".`);
    }
  }
  return list;
}

register(
  defineTask({
    id: 'mail.send',
    title: 'Send mail',
    summary: 'Send a plain text message from the stored mail account',
    whenToUse:
      'Sending or replying to mail when the person asked for it. The first call only returns the message as it would go out, with a hash; show it to the person and, once they approve, call again with the same arguments and that hash as "confirm". A message cannot be recalled once sent. A copy is added to the Sent mailbox. Attachments are not supported.',
    risk: 'destroy',
    cost: 'cheap',
    idempotent: false,
    private: true,
    mcp: true,
    errors: ['MAIL_NOT_CONFIGURED', 'MAIL_SEND_NOT_CONFIGURED', 'MAIL_LOGIN_FAILED', 'MAIL_CONNECT_FAILED', 'MAIL_SEND_REFUSED', 'NEEDS_CONFIRM', 'PLAN_MISMATCH'],
    input: {
      type: 'object',
      required: ['to', 'subject', 'text'],
      properties: {
        to: { type: 'array', label: 'To', minItems: 1, items: { type: 'string' }, description: 'Recipients, as plain e-mail addresses.' },
        cc: { type: 'array', label: 'Cc', items: { type: 'string' }, description: 'Copy recipients, as plain e-mail addresses.' },
        subject: { type: 'string', label: 'Subject', description: 'Subject line.' },
        text: { type: 'string', label: 'Body', description: 'Plain text body.' },
        inReplyTo: { type: 'string', label: 'Reply to', description: 'messageId of the message being answered, as mail.fetch returned it, so the reply joins its thread.' },
      },
    },
    output: {
      type: 'object',
      properties: {
        messageId: { type: 'string', description: 'Message-ID of the sent message.' },
        accepted: { type: 'array', description: 'Recipients the server accepted.' },
        rejected: { type: 'array', description: 'Recipients the server refused.' },
        sentCopy: { type: 'string', description: 'Mailbox the copy was added to, or null when none was kept.' },
      },
    },
    examples: [
      { description: 'See the message as it would go out', command: 'turink-toys mail.send --to someone@example.com --subject "Hello" --text "Hi" --json' },
      { description: 'Send it once the person approved', command: 'turink-toys mail.send --to someone@example.com --subject "Hello" --text "Hi" --confirm sha256:… --json' },
    ],

    // The plan is the whole message, so the hash a person approves covers the
    // recipients, the subject and every word of the body.
    async plan(run, input) {
      const stored = account.require();
      if (!stored.smtp) {
        fail('MAIL_SEND_NOT_CONFIGURED', 'Sending is not set up for the stored mail account.', {
          hint: 'A person has to enter the SMTP server and sending address on the MCP screen of the Turink Toys window.',
        });
      }
      const message = {
        from: stored.smtp.from,
        to: addressList('to', input.to),
        cc: addressList('cc', input.cc || []),
        subject: input.subject,
        text: input.text,
        inReplyTo: input.inReplyTo || null,
      };
      const count = message.to.length + message.cc.length;
      return { items: [message], summary: `Send "${message.subject}" to ${count} recipient(s)` };
    },

    present: presentSend,

    async execute(run, input, plan) {
      const result = await smtp.send(account.require(), plan.items[0]);
      if (result.sentCopy === null) {
        run.warn('MAIL_NO_SENT_COPY', {
          message: result.copyError ? `The message was sent, but no copy was kept: ${result.copyError}` : 'The message was sent, but no Sent mailbox was found for the copy.',
        });
      }
      return { messageId: result.messageId, accepted: result.accepted, rejected: result.rejected, sentCopy: result.sentCopy };
    },
  })
);
