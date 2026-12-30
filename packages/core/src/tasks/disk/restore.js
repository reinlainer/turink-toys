'use strict';

const { defineTask } = require('../../kernel/manifest');
const { register } = require('../../kernel/registry');
const { restoreInput, RESTORE_OUTPUT, presentRestore, restoreRun } = require('../../kernel/restore');

register(
  defineTask({
    id: 'disk.restore',
    title: 'Restore from Trash',
    summary: 'Return items a previous cleanup moved to the Trash',
    whenToUse:
      'Undoing a disk.clean run whose result is still in the Trash. Needs the run identifier that the cleanup reported.',
    risk: 'create',
    cost: 'proportional',
    idempotent: false,
    errors: ['SRC_NOT_FOUND', 'NEEDS_PRIVILEGE', 'PARTIAL'],
    input: restoreInput('Which cleanup to undo.', 'disk.clean'),
    output: RESTORE_OUTPUT,
    examples: [
      {
        description: 'Undo the cleanup recorded under a run identifier',
        command: 'turink-toys disk.restore 0mtcgh29y6f9826232b --json',
      },
    ],
    present: presentRestore,
    execute: (run, input) => restoreRun(run, input.run, { tasks: ['disk.clean'], what: 'cleanup' }),
  })
);
