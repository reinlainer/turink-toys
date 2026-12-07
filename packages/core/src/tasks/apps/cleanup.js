'use strict';

const { defineTask } = require('../../kernel/manifest');
const { register } = require('../../kernel/registry');
const { fail } = require('../../kernel/errors');
const { assertUnderHome } = require('../../kernel/paths');
const { inProtectedData } = require('../../kernel/trash');
const { formatBytes } = require('../../kernel/format');
const { row } = require('../../kernel/present');
const { listApps, sizeOf } = require('./bundles');
const { needsFullDiskAccess, trashPlanned } = require('./removal');
const leftovers = require('./leftovers');

register(
  defineTask({
    id: 'apps.cleanup',
    title: 'Finish app removals',
    summary: 'Move the data folders an earlier app removal could not move to the Trash',
    whenToUse:
      'Finishing an apps.uninstall run that removed the application but left data folders behind, usually ones macOS protects from other apps. apps.list reports them as leftovers. The plan lists each folder still in place and says needsFullDiskAccess when the access that moving protected folders needs is missing (Full Disk Access for Turink Toys in the window, for the terminal app on the command line); grant it first. Folders moved are dropped from the pending list and those that still fail stay on it. Everything goes to the Trash and apps.restore puts it back.',
    risk: 'destroy',
    cost: 'proportional',
    idempotent: false,
    errors: ['NOTHING_PENDING', 'NEEDS_CONFIRM', 'PLAN_MISMATCH', 'LOCKED', 'PARTIAL'],
    input: {
      type: 'object',
      properties: {
        paths: {
          label: 'Folders',
          type: 'array',
          positional: true,
          description: 'Which pending folders to clean up. All of them when omitted.',
        },
      },
    },
    output: {
      type: 'object',
      properties: {
        freedBytes: { type: 'integer', description: 'Space moved to the Trash.' },
        trashed: { type: 'array', description: 'Paths moved, with their original locations and names in the Trash.' },
        failed: { type: 'array', description: 'Folders still in place, which stay on the pending list.' },
      },
    },
    examples: [
      {
        description: 'See which leftover folders would be moved to the Trash',
        command: 'turink-toys apps.cleanup --json',
      },
      {
        description: 'Confirm the plan returned by the previous call',
        command: 'turink-toys apps.cleanup --confirm sha256:… --json',
      },
    ],

    async plan(run, input) {
      const waiting = leftovers.pending(await listApps());
      const wanted = input.paths && input.paths.length > 0 ? new Set(input.paths) : null;
      const chosen = wanted ? waiting.filter((entry) => wanted.has(entry.path)) : waiting;
      if (chosen.length === 0) {
        fail('NOTHING_PENDING', 'No data folder left by an app removal is waiting to be cleaned up.', {
          hint: 'Run "turink-toys apps.list --json" and look at leftovers for what is pending.',
        });
      }

      const items = chosen.map((entry) => {
        assertUnderHome(entry.path);
        const size = sizeOf(entry.path);
        return {
          app: entry.app,
          kind: 'data',
          path: entry.path,
          since: entry.since,
          bytes: size.bytes,
          ...(size.complete ? {} : { sizeUnknown: true }),
          ...(inProtectedData(entry.path) ? { protected: true } : {}),
        };
      });
      const bytes = items.reduce((sum, item) => sum + item.bytes, 0);
      const sizeUnknown = items.some((item) => item.sizeUnknown);
      const total = sizeUnknown ? `at least ${formatBytes(bytes)}` : formatBytes(bytes);
      const apps = [...new Set(items.map((item) => item.app))];
      return {
        items,
        bytes,
        sizeUnknown,
        needsFullDiskAccess: needsFullDiskAccess(items),
        summary: `${items.length} folder(s) left by removing ${apps.join(', ')}, ${total}`,
      };
    },

    present(result, t) {
      return {
        rows: [
          row(t('result.cleaned', 'Cleaned up'), ((result && result.trashed) || []).length.toString(), 'good'),
          row(t('result.reclaimed', 'Reclaimed'), result.freedReadable),
          ((result && result.failed) || []).length > 0
            ? row(t('result.failed', 'Failed'), String(result.failed.length), 'warn')
            : null,
        ].filter(Boolean),
        notes: [
          result && result.restorable ? t('result.restorable', 'Moved to the Trash and can be restored.') : null,
          ...((result && result.failed) || []).map((item) => `${t('result.notMoved', 'Not moved')}: ${item.path}`),
        ],
      };
    },

    async execute(run, input, plan) {
      const { trashed, failed, freed } = await trashPlanned(run, plan.items);
      leftovers.forget(trashed.map((item) => item.from));
      return {
        apps: [...new Set(trashed.map((item) => item.app))],
        freedBytes: freed,
        freedReadable: formatBytes(freed),
        trashed,
        failed,
        partial: failed.length > 0,
        restorable: trashed.length > 0,
      };
    },
  })
);
