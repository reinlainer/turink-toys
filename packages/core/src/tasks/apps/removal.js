'use strict';

const { moveToTrash, inProtectedData, PROTECTED_REASON } = require('../../kernel/trash');
const { hasFullDiskAccess } = require('../../kernel/access');

// Shared by apps.uninstall and apps.cleanup, which move the same kinds of
// planned items and have to report them the same way.

// True when the plan holds folders macOS protects from other apps and this
// process is known to lack the access that moving them needs. It sits beside
// the items rather than among them, so granting access between the plan and
// its confirmation does not change the plan's hash.
function needsFullDiskAccess(items) {
  return items.some((item) => item.protected) && hasFullDiskAccess() === false;
}

// Items are moved in plan order. An application that cannot be moved has the
// rest of its items skipped, so its data is never removed from under it. Once
// macOS has refused one protected folder the others would only raise the same
// prompt and fail, so they are reported without being tried.
async function trashPlanned(run, items) {
  const trashed = [];
  const failed = [];
  const removedApps = [];
  const skippedApps = new Set();
  let freed = 0;
  let refusedProtected = false;

  for (const [index, item] of items.entries()) {
    run.progress(index + 1, items.length, item.path, 'path');
    if (skippedApps.has(item.app)) continue;

    if (refusedProtected && inProtectedData(item.path)) {
      failed.push({ app: item.app, kind: item.kind, path: item.path, reason: PROTECTED_REASON, protected: true });
      run.warn('REMOVE_FAILED', { path: item.path, reason: PROTECTED_REASON });
      continue;
    }

    const outcome = await moveToTrash(item.path);
    if (outcome.ok) {
      trashed.push({ app: item.app, kind: item.kind, from: item.path, trashName: outcome.trashName, bytes: item.bytes });
      freed += item.bytes;
      if (item.kind === 'app') removedApps.push(item.app);
    } else {
      failed.push({
        app: item.app,
        kind: item.kind,
        path: item.path,
        reason: outcome.reason,
        protected: outcome.protected === true,
      });
      run.warn('REMOVE_FAILED', { path: item.path, reason: outcome.reason, detail: outcome.detail });
      if (outcome.protected) refusedProtected = true;
      if (item.kind === 'app') skippedApps.add(item.app);
    }
  }

  return { trashed, failed, removedApps, freed };
}

module.exports = { needsFullDiskAccess, trashPlanned };
