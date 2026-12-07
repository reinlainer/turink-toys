'use strict';

const path = require('path');
const { defineTask } = require('../../kernel/manifest');
const { register } = require('../../kernel/registry');
const { fail } = require('../../kernel/errors');
const { assertUnderHome, assertAppBundle } = require('../../kernel/paths');
const { inProtectedData } = require('../../kernel/trash');
const { formatBytes } = require('../../kernel/format');
const { row } = require('../../kernel/present');
const { listApps, findLeftovers, removalFacts, sizeOf } = require('./bundles');
const { needsFullDiskAccess, trashPlanned } = require('./removal');
const leftovers = require('./leftovers');

// A caller may name an application the way it knows it: the path apps.list
// reported, the bundle identifier, or the name shown in Finder.
function resolveApps(requested, installed) {
  const chosen = [];
  for (const raw of requested) {
    const wanted = String(raw).trim();
    const lower = wanted.toLowerCase();
    const matches = installed.filter(
      (app) =>
        app.path === path.resolve(wanted) ||
        app.bundleId === wanted ||
        app.names.some((name) => name.toLowerCase() === lower)
    );

    if (matches.length === 0) {
      fail('UNKNOWN_APP', `No installed application matches "${wanted}".`, {
        hint: 'Run "turink-toys apps.list --json" and pass a path, bundle identifier or name from it.',
        details: { app: wanted },
      });
    }
    if (matches.length > 1) {
      fail('UNKNOWN_APP', `"${wanted}" matches more than one application.`, {
        hint: `Pass the path instead: ${matches.map((app) => app.path).join(', ')}.`,
        details: { app: wanted },
      });
    }

    const app = matches[0];
    if (app.protected) {
      fail('APP_PROTECTED', `${app.name} cannot be removed by this tool.`, {
        hint:
          app.protected === 'system'
            ? 'Applications protected by System Integrity Protection ship with macOS and are left alone.'
            : 'Turink Toys is removed with "brew uninstall --cask turink-toys".',
        details: { app: app.name },
      });
    }
    if (app.running) {
      fail('APP_RUNNING', `${app.name} is running.`, {
        hint: `Quit ${app.name}, then run the same command again.`,
        retryable: true,
        details: { app: app.name },
      });
    }
    // A file provider's folder holds the account's files, some perhaps not
    // uploaded yet, and once its app is gone macOS refuses to move the folder
    // until the app is installed again and the account disconnected. So the
    // account is disconnected first, from inside the app, which also has macOS
    // remove the folder. This tool never removes such a folder itself.
    if (app.cloudStorage && app.cloudStorage.length > 0) {
      fail('APP_CLOUD_CONNECTED', `${app.name} still has a cloud storage account connected.`, {
        hint: `Disconnect the account in ${app.name} first, which also removes ${app.cloudStorage.join(', ')}, then run the same command again. Removing the app first leaves that folder behind, and macOS will not let it be moved until the app is installed again.`,
        retryable: true,
        details: { app: app.name, folders: app.cloudStorage },
      });
    }
    if (!chosen.includes(app)) chosen.push(app);
  }
  return chosen;
}

register(
  defineTask({
    id: 'apps.uninstall',
    title: 'Remove applications',
    summary: 'Move applications and the files they left in the Library to the Trash',
    whenToUse:
      'Removing an application completely. The plan lists the application and every settings, cache and data folder found under its bundle identifier or under the identifier of a helper or extension shipped inside it, plus the data groups its signature declares, each with the basis for including it. A data group another installed app from the same vendor also declares is listed under kept and left in place. Items macOS protects from other apps are marked protected and can only be moved with Full Disk Access (for Turink Toys in the window, for the terminal app on the command line); the plan says needsFullDiskAccess when such items are present and that access is missing, so it can be granted before confirming. Data folders that still could not be moved once the app was removed are kept on a pending list (apps.list reports it as leftovers) and apps.cleanup finishes them later. Sizes it could not read are marked sizeUnknown. An app with a cloud storage account still connected is refused until the account is disconnected in the app. Everything goes to the Trash and apps.restore puts it back.',
    risk: 'destroy',
    cost: 'proportional',
    idempotent: false,
    errors: ['UNKNOWN_APP', 'APP_PROTECTED', 'APP_RUNNING', 'APP_CLOUD_CONNECTED', 'NEEDS_CONFIRM', 'PLAN_MISMATCH', 'NEEDS_PRIVILEGE', 'LOCKED', 'PARTIAL'],
    input: {
      type: 'object',
      required: ['apps'],
      properties: {
        apps: {
          label: 'Applications',
          type: 'array',
          positional: true,
          minItems: 1,
          description: 'Which applications to remove, by path, bundle identifier or name.',
          optionsFrom: {
            task: 'apps.list',
            list: 'apps',
            value: 'path',
            label: 'name',
            note: 'version',
          },
        },
        keepData: {
          label: 'Keep data',
          type: 'boolean',
          default: false,
          description: 'Remove only the application and leave its settings and data in place.',
        },
      },
    },
    output: {
      type: 'object',
      properties: {
        freedBytes: { type: 'integer', description: 'Space moved to the Trash.' },
        trashed: { type: 'array', description: 'Paths moved, with their original locations and names in the Trash.' },
      },
    },
    examples: [
      {
        description: 'Ask what removing an application would move to the Trash',
        command: 'turink-toys apps.uninstall "ChatGPT" --json',
      },
      {
        description: 'Confirm the plan returned by the previous call',
        command: 'turink-toys apps.uninstall "ChatGPT" --confirm sha256:… --json',
      },
      {
        description: 'Remove only the application, keeping its settings',
        command: 'turink-toys apps.uninstall com.example.editor --keep-data --json',
      },
    ],

    // The application comes first in each group so that, if it cannot be
    // moved, its data is left alone rather than removed from under it.
    async plan(run, input) {
      const installed = await listApps();
      const chosen = resolveApps(input.apps, installed);

      const items = [];
      const kept = [];
      for (const app of chosen) {
        assertAppBundle(app.path);
        const size = sizeOf(app.path);
        items.push({
          app: app.name,
          kind: 'app',
          basis: 'bundle',
          ...(app.bundleId ? { bundleId: app.bundleId } : {}),
          path: app.path,
          bytes: size.bytes,
          ...(size.complete ? {} : { sizeUnknown: true }),
        });
        if (input.keepData || !app.bundleId) continue;
        const facts = await removalFacts(app, installed);
        const leftovers = findLeftovers(app, installed, undefined, facts);
        for (const leftover of leftovers.items) {
          assertUnderHome(leftover.path);
          items.push({
            app: app.name,
            kind: 'data',
            ...leftover,
            ...(inProtectedData(leftover.path) ? { protected: true } : {}),
          });
        }
        for (const entry of leftovers.kept) kept.push({ app: app.name, ...entry });
      }

      const bytes = items.reduce((sum, item) => sum + item.bytes, 0);
      const sizeUnknown = items.some((item) => item.sizeUnknown);
      const data = items.filter((item) => item.kind === 'data').length;
      const total = sizeUnknown ? `at least ${formatBytes(bytes)}` : formatBytes(bytes);
      return {
        items,
        kept,
        bytes,
        sizeUnknown,
        needsFullDiskAccess: needsFullDiskAccess(items),
        summary: `${chosen.map((app) => app.name).join(', ')} and ${data} related item(s), ${total}`,
      };
    },

    present(result, t) {
      return {
        rows: [
          row(t('result.appsRemoved', 'Applications removed'), ((result && result.apps) || []).join(', '), 'good'),
          row(t('result.reclaimed', 'Reclaimed'), result.freedReadable),
          ((result && result.failed) || []).length > 0
            ? row(t('result.failed', 'Failed'), String(result.failed.length), 'warn')
            : null,
        ].filter(Boolean),
        // Each item left in place is named, so a partial run says what remains
        // rather than only how many.
        notes: [
          result && result.restorable ? t('result.restorable', 'Moved to the Trash and can be restored.') : null,
          ...((result && result.failed) || []).map((item) => `${t('result.notMoved', 'Not moved')}: ${item.path}`),
          ((result && result.pending) || []).length > 0
            ? t('result.pendingCleanup', 'The data folders not moved are kept on the pending list. Run apps.cleanup to finish once Full Disk Access is allowed (for the terminal app on the command line).')
            : null,
        ],
      };
    },

    async execute(run, input, plan) {
      const { trashed, failed, removedApps, freed } = await trashPlanned(run, plan.items);

      // Data left behind by an app that did go to the Trash is what makes a
      // removal unfinished. It is kept so apps.cleanup can finish it later.
      const bundleIds = new Map(plan.items.filter((item) => item.kind === 'app').map((item) => [item.app, item.bundleId]));
      const since = new Date().toISOString();
      const left = failed
        .filter((item) => item.kind === 'data' && removedApps.includes(item.app))
        .map((item) => ({ app: item.app, bundleId: bundleIds.get(item.app) || null, path: item.path, run: run.id, since }));
      leftovers.remember(left);

      return {
        apps: removedApps,
        freedBytes: freed,
        freedReadable: formatBytes(freed),
        trashed,
        failed,
        pending: left.map((item) => item.path),
        partial: failed.length > 0,
        restorable: trashed.length > 0,
      };
    },
  })
);
