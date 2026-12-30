'use strict';

const { fail } = require('./errors');
const journal = require('./journal');
const { row } = require('./present');
const { restoreItems } = require('./trash');

// Undoes a run that moved things to the Trash. Every domain that removes
// something has a task for this; they differ in wording and in whose runs they
// take, and share everything else through here.

// `description` says which kind of run to name, `from` the task whose runs a
// person is offered to choose from.
function restoreInput(description, from) {
  return {
    type: 'object',
    required: ['run'],
    properties: {
      run: {
        label: 'Run identifier',
        type: 'string',
        positional: true,
        description,
        // Recent runs rather than a task, since what can be restored is a
        // matter of history rather than of configuration.
        optionsFrom: { runs: from },
      },
    },
  };
}

const RESTORE_OUTPUT = {
  type: 'object',
  properties: {
    restored: { type: 'array', description: 'Paths returned to their original location.' },
    failed: { type: 'array', description: 'Items that could not be returned, as { path, reason }.' },
  },
};

function presentRestore(result, t) {
  const { restored = [], failed = [] } = result || {};
  return {
    rows: [
      row(t('result.restored', 'Restored'), String(restored.length), 'good'),
      failed.length > 0 ? row(t('result.failed', 'Failed'), String(failed.length), 'warn') : null,
    ].filter(Boolean),
    notes: restored.slice(0, 6),
  };
}

// `tasks` are the ones whose runs may be undone here, `what` names such a run
// in the message for any other.
async function restoreRun(run, id, { tasks, what }) {
  const events = journal.read(id) || [];
  const start = events.find((e) => e.event === 'run.start');
  if (!start || !tasks.includes(start.task)) {
    fail('SRC_NOT_FOUND', `There is no ${what} recorded under "${id}".`, {
      hint: `Run "turink-toys runs list --json" to find the identifier of a run of ${tasks.join(' or ')}.`,
    });
  }

  const result = events.find((e) => e.event === 'run.end')?.result;
  if (result?.permanent) {
    fail('SRC_NOT_FOUND', `Run "${id}" deleted permanently and cannot be undone.`, {
      hint: 'Permanent deletions leave nothing in the Trash to return.',
    });
  }
  const trashed = result?.trashed ?? [];
  if (trashed.length === 0) {
    fail('SRC_NOT_FOUND', `Run "${id}" moved nothing to the Trash.`, {
      hint: 'Only a removal that was confirmed and completed can be restored.',
    });
  }

  const { restored, failed } = await restoreItems(run, trashed);
  return { sourceRun: id, restored, failed, partial: failed.length > 0 };
}

module.exports = { restoreInput, RESTORE_OUTPUT, presentRestore, restoreRun };
