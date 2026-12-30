'use strict';

const { defineTask } = require('../../kernel/manifest');
const { register } = require('../../kernel/registry');
const { restoreInput, RESTORE_OUTPUT, presentRestore, restoreRun } = require('../../kernel/restore');

register(
  defineTask({
    id: 'apps.restore',
    title: 'Restore applications',
    summary: 'Return applications and their files that a previous removal or cleanup moved to the Trash',
    whenToUse:
      'Undoing an apps.uninstall or apps.cleanup run whose result is still in the Trash. Needs the run identifier that the run reported.',
    risk: 'create',
    cost: 'proportional',
    idempotent: false,
    errors: ['SRC_NOT_FOUND', 'NEEDS_PRIVILEGE', 'PARTIAL'],
    input: restoreInput('Which removal or cleanup to undo.', 'apps.uninstall'),
    output: RESTORE_OUTPUT,
    examples: [
      {
        description: 'Undo the removal recorded under a run identifier',
        command: 'turink-toys apps.restore 0mtcgh29y6f9826232b --json',
      },
    ],
    present: presentRestore,
    execute: (run, input) => restoreRun(run, input.run, { tasks: ['apps.uninstall', 'apps.cleanup'], what: 'application removal' }),
  })
);
