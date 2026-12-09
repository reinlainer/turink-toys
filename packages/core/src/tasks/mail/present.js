'use strict';

const { row } = require('../../kernel/present');

function presentStatus(result, t) {
  if (!result || result.configured === undefined) return { rows: [], notes: [] };
  return {
    rows: [
      row(
        t('result.mailAccount', 'Mail account'),
        result.configured ? t('result.mailConfigured', 'Stored') : t('result.mailNotConfigured', 'Not set up'),
        result.configured ? 'good' : 'warn'
      ),
      ...(result.mailboxes || []).map((m) =>
        row(m.mailbox, t('result.mailReadUpTo', 'Read up to {date}', { date: m.date || '—' }))
      ),
    ],
    notes: [
      result.configured ? null : t('result.mailSetupNote', 'Enter the account on the MCP screen of the Turink Toys window.'),
    ].filter(Boolean),
  };
}

function presentFetch(result, t) {
  if (!result || !Array.isArray(result.messages)) return { rows: [], notes: [] };
  return {
    rows: [
      row(t('result.mailFetched', 'Messages read'), String(result.messages.length)),
      row(t('result.mailRemaining', 'Still to read'), String(result.remaining ?? 0)),
      ...result.messages.map((m) => row(m.date ? m.date.slice(0, 16).replace('T', ' ') : '—', m.subject ?? t('result.mailNoSubject', '(no subject)'))),
    ],
    notes: [
      result.next ? t('result.mailCommitNote', 'Run mail.commit with the values in "next" once these messages are handled.') : null,
    ].filter(Boolean),
  };
}

function presentCommit(result, t) {
  if (!result || !result.current) return { rows: [], notes: [] };
  return {
    rows: [row(result.mailbox, t('result.mailReadUpTo', 'Read up to {date}', { date: result.current.date || '—' }), 'good')],
    notes: [],
  };
}

function presentSend(result, t) {
  if (!result || !Array.isArray(result.accepted)) return { rows: [], notes: [] };
  return {
    rows: [
      row(t('result.mailSent', 'Sent to'), String(result.accepted.length), 'good'),
      result.rejected.length > 0 ? row(t('result.mailRejected', 'Refused'), result.rejected.join(', '), 'warn') : null,
      row(t('result.mailSentCopy', 'Copy kept in'), result.sentCopy || '—', result.sentCopy ? null : 'warn'),
    ].filter(Boolean),
    notes: [],
  };
}

function presentAttachment(result, t) {
  if (!result || !result.path) return { rows: [], notes: [] };
  return {
    rows: [
      row(t('result.mailAttachmentSaved', 'Saved to'), result.path, 'good'),
      row(t('result.mailAttachmentSize', 'Size'), String(result.size)),
    ],
    notes: [],
  };
}

module.exports = { presentStatus, presentFetch, presentCommit, presentSend, presentAttachment };
