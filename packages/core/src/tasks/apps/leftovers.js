'use strict';

const fs = require('fs');
const path = require('path');
const { dirs } = require('../../kernel/paths');

// Data folders a removal planned but could not move, kept so the removal can
// be finished later instead of being forgotten once its notice is closed. The
// run journal is not enough for this: it is pruned after a month, and a person
// may grant access or come back to the list much later.
//
// Only what a removal itself planned is ever listed here. An entry stops being
// pending when its folder is gone, whether this tool or the person moved it,
// and when its application is installed again, since the folder is then that
// installation's data rather than a leftover.

const FILE = path.join(dirs.state, 'app-leftovers.json');

function load(file) {
  try {
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
    return Array.isArray(parsed.items) ? parsed.items : [];
  } catch {
    return [];
  }
}

function save(items, file) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify({ items }, null, 2));
}

function exists(target) {
  try {
    fs.lstatSync(target);
    return true;
  } catch (err) {
    // A folder macOS will not even let this process look at is still there.
    return err.code !== 'ENOENT';
  }
}

// What is still waiting, given the applications installed now. Entries that
// no longer apply are dropped from the file as well, so a reinstalled app's
// data does not come back as a leftover after a later removal by other means.
function pending(installed, file = FILE) {
  const items = load(file);
  const reinstalled = new Set(installed.map((app) => app.bundleId).filter(Boolean));
  const live = items.filter((item) => exists(item.path) && !(item.bundleId && reinstalled.has(item.bundleId)));
  if (live.length !== items.length) {
    try {
      save(live, file);
    } catch {
      // Tidying the list must never fail the read that noticed it.
    }
  }
  return live;
}

// A folder left behind again replaces its earlier entry, keeping the date it
// was first left so the list says how long it has been waiting.
function remember(entries, file = FILE) {
  if (entries.length === 0) return;
  const items = load(file);
  const byPath = new Map(items.map((item) => [item.path, item]));
  for (const entry of entries) {
    const earlier = byPath.get(entry.path);
    byPath.set(entry.path, { ...entry, since: earlier ? earlier.since : entry.since });
  }
  save([...byPath.values()], file);
}

function forget(paths, file = FILE) {
  if (paths.length === 0) return;
  const gone = new Set(paths);
  const items = load(file);
  const kept = items.filter((item) => !gone.has(item.path));
  if (kept.length !== items.length) save(kept, file);
}

module.exports = { pending, remember, forget, FILE };
