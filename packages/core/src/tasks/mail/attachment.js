'use strict';

const crypto = require('crypto');
const path = require('path');
const { defineTask } = require('../../kernel/manifest');
const { register } = require('../../kernel/registry');
const { fail } = require('../../kernel/errors');
const account = require('./account');
const client = require('./client');
const save = require('./save');
const { presentAttachment } = require('./present');

const MB = 1024 * 1024;
// The whole message is held in memory while the attachment is taken out of
// it. Base64 makes an attachment about 1.37 times larger in the message, and
// the rest leaves room for the other parts of the same message.
const MESSAGE_FACTOR = 3;

function listing(attachments) {
  return attachments.map(({ index, name, type, size }) => ({ index, name, type, size }));
}

function pick(attachments, input) {
  if (input.index !== undefined) {
    const found = attachments.find((a) => a.index === input.index);
    if (!found) {
      fail('MAIL_ATTACHMENT_MISSING', `The message has ${attachments.length} attachment(s), so there is no attachment ${input.index}.`, {
        hint: 'Use an index from the attachments list in "details".',
        details: { attachments: listing(attachments) },
      });
    }
    return found;
  }
  const wanted = input.name.normalize('NFC');
  const matches = attachments.filter((a) => (a.name || '').normalize('NFC') === wanted);
  if (matches.length === 0) {
    fail('MAIL_ATTACHMENT_MISSING', `The message has no attachment named "${input.name}".`, {
      hint: 'Use a name or index from the attachments list in "details".',
      details: { attachments: listing(attachments) },
    });
  }
  if (matches.length > 1) {
    fail('MAIL_ATTACHMENT_AMBIGUOUS', `${matches.length} attachments are named "${input.name}".`, {
      hint: 'Pass --index with one of the indexes in "details" instead of --name.',
      details: { attachments: listing(matches) },
    });
  }
  return matches[0];
}

register(
  defineTask({
    id: 'mail.attachment',
    title: 'Save mail attachment',
    summary: 'Save one attachment of one message to a file, without changing anything on the server',
    whenToUse:
      'Taking the content of one attachment that mail.fetch listed. Name the message by its uid and the attachment by its name or by its index in that list; only that attachment is saved. Saves to a folder in the temporary folder unless --output names another folder under the home directory, never overwrites a file (a number is added to the name instead) and returns the path. Opens the mailbox read-only and leaves read marks untouched.',
    risk: 'create',
    cost: 'proportional',
    idempotent: false,
    mcp: true,
    private: true,
    errors: [
      'MAIL_NOT_CONFIGURED',
      'MAIL_LOGIN_FAILED',
      'MAIL_CONNECT_FAILED',
      'MAIL_MAILBOX_MISSING',
      'MAIL_MESSAGE_MISSING',
      'MAIL_ATTACHMENT_MISSING',
      'MAIL_ATTACHMENT_AMBIGUOUS',
      'MAIL_ATTACHMENT_TOO_LARGE',
      'OUTSIDE_HOME',
    ],
    input: {
      type: 'object',
      required: ['uid'],
      properties: {
        uid: { type: 'integer', label: 'Message', description: 'The uid of the message, as mail.fetch returned it.', minimum: 1 },
        name: { type: 'string', label: 'Attachment name', description: 'Name of the attachment, as in the attachments list of mail.fetch. Give this or index.' },
        index: { type: 'integer', label: 'Attachment number', description: 'Index of the attachment in the attachments list of mail.fetch, counted from 1. Give this or name.', minimum: 1 },
        mailbox: { type: 'string', label: 'Mailbox', description: 'Mailbox the message is in.', default: 'INBOX' },
        output: { type: 'string', label: 'Save to folder', description: 'Folder to save the file in, under the home directory. Created when missing. Leave it out to use a folder in the temporary folder.' },
        maxMb: { type: 'integer', label: 'Size limit (MB)', description: 'Largest attachment to save, in megabytes.', default: 25, minimum: 1, maximum: 50 },
      },
    },
    output: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Absolute path of the saved file.' },
        name: { type: 'string', description: 'Name of the attachment in the message.' },
        savedAs: { type: 'string', description: 'File name it was saved under; differs from name when unsafe characters were replaced or the name was taken.' },
        index: { type: 'integer', description: 'Index of the attachment in the attachments list of mail.fetch.' },
        type: { type: 'string', description: 'Content type the message declares.' },
        size: { type: 'integer', description: 'Size of the saved file in bytes.' },
        sha256: { type: 'string', description: 'SHA-256 of the saved file.' },
        mailbox: { type: 'string', description: 'Mailbox read.' },
        uid: { type: 'integer', description: 'Message read.' },
      },
    },
    examples: [
      { description: 'Save the attachment with this name', command: 'turink-toys mail.attachment --uid 4821 --name report.pdf --json' },
      { description: 'Save the second attachment to a folder', command: 'turink-toys mail.attachment --uid 4821 --index 2 --output ~/Downloads --json' },
    ],
    present: presentAttachment,

    async execute(run, input) {
      if ((input.name === undefined) === (input.index === undefined)) {
        fail('INVALID_INPUT', 'Give either "name" or "index" to choose the attachment, not both and not neither.');
      }
      if (input.name !== undefined && input.name.trim() === '') {
        fail('INVALID_INPUT', '"name" is empty.');
      }
      const maxBytes = input.maxMb * MB;
      const folder = save.resolveFolder(input.output);
      const stored = account.require();
      const imap = await client.open(stored);
      let message;
      try {
        message = await client.readMessage(imap, { mailbox: input.mailbox, uid: input.uid, maxMessageBytes: maxBytes * MESSAGE_FACTOR });
      } finally {
        await imap.logout().catch(() => {});
      }

      const chosen = pick(message.attachments, input);
      if (chosen.content.length > maxBytes) {
        fail('MAIL_ATTACHMENT_TOO_LARGE', `The attachment is ${chosen.content.length} bytes, more than the ${maxBytes} bytes allowed for this call.`, {
          hint: 'Raise --max-mb (at most 50) if it should be saved.',
          details: { attachmentBytes: chosen.content.length, maxBytes },
        });
      }
      const target = save.writeNew(folder, save.safeName(chosen.name, chosen.index), chosen.content);
      return {
        path: target,
        name: chosen.name,
        savedAs: path.basename(target),
        index: chosen.index,
        type: chosen.type,
        size: chosen.content.length,
        sha256: crypto.createHash('sha256').update(chosen.content).digest('hex'),
        mailbox: input.mailbox,
        uid: input.uid,
      };
    },
  })
);
