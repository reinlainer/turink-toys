'use strict';

const { defineTask } = require('../../kernel/manifest');
const { register } = require('../../kernel/registry');
const { restoreInput, RESTORE_OUTPUT, presentRestore, restoreRun } = require('../../kernel/restore');

register(
  defineTask({
    id: 'images.restore',
    title: 'Restore photos',
    summary: 'Return photos that a previous images.trash moved to the Trash',
    whenToUse:
      'Undoing an images.trash run whose photos are still in the Trash. Needs the run identifier that the removal reported. A photo whose original name has been taken since is reported rather than overwritten.',
    risk: 'create',
    cost: 'proportional',
    idempotent: false,
    errors: ['SRC_NOT_FOUND', 'NEEDS_PRIVILEGE', 'PARTIAL'],
    input: restoreInput('Which removal to undo.', 'images.trash'),
    output: RESTORE_OUTPUT,
    examples: [
      {
        description: 'Undo the removal recorded under a run identifier',
        command: 'turink-toys images.restore 0mtcgh29y6f9826232b --json',
      },
    ],
    present: presentRestore,
    execute: (run, input) => restoreRun(run, input.run, { tasks: ['images.trash'], what: 'photo removal' }),
  })
);
