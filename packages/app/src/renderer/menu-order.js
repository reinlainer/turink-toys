'use strict';

// The order of the sidebar and the contents of the menu bar menu, shared by
// the main process, which builds the menu, and the Settings screen, which
// edits both. A saved list is only a preference: names it holds that this
// build does not know are dropped, and screens it has never seen are kept.

(function (root) {
  // What the menu bar menu held before it could be changed, and still holds
  // until someone changes it.
  const DEFAULT_TRAY = ['screen:clipboard', 'screen:power', 'folders', 'tunnel'];

  // The Folders screen is left out: the folders submenu already ends with a
  // way into it, and both would carry the same name.
  const TRAY_SUBMENUS = ['folders', 'tunnel'];
  const SKIPPED_SCREENS = ['folders'];

  function unique(list) {
    return [...new Set(list)];
  }

  // The saved screens that still exist, in the saved order, then every other
  // screen in its built-in place at the end. A screen added after the order
  // was saved therefore appears last rather than not at all.
  function orderScreens(saved, ids) {
    const known = new Set(ids);
    const kept = Array.isArray(saved) ? unique(saved.filter((id) => known.has(id))) : [];
    return [...kept, ...ids.filter((id) => !kept.includes(id))];
  }

  function isDefaultOrder(saved, ids) {
    return orderScreens(saved, ids).every((id, index) => id === ids[index]);
  }

  function trayCandidates(screenIds) {
    return [...screenIds.filter((id) => !SKIPPED_SCREENS.includes(id)).map((id) => `screen:${id}`), ...TRAY_SUBMENUS];
  }

  // Unlike the sidebar, a new screen is not added on its own: the menu holds
  // only what someone put there.
  function trayEntries(saved, candidates) {
    const known = new Set(candidates);
    return unique((Array.isArray(saved) ? saved : DEFAULT_TRAY).filter((id) => known.has(id)));
  }

  function isDefaultTray(saved, candidates) {
    const now = trayEntries(saved, candidates);
    const base = trayEntries(null, candidates);
    return now.length === base.length && now.every((id, index) => id === base[index]);
  }

  // Moves one item to a new index, counted in the list as it is before the
  // move. Out-of-range targets are pulled to the nearest end.
  function move(list, from, to) {
    if (from < 0 || from >= list.length) return list.slice();
    const next = list.slice();
    const [item] = next.splice(from, 1);
    next.splice(Math.max(0, Math.min(to, next.length)), 0, item);
    return next;
  }

  // Where a dragged row lands when dropped before or after another row.
  function dropIndex(from, over, after) {
    let to = over + (after ? 1 : 0);
    if (from < to) to -= 1;
    return to;
  }

  const api = { DEFAULT_TRAY, orderScreens, isDefaultOrder, trayCandidates, trayEntries, isDefaultTray, move, dropIndex };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.TurinkMenuOrder = api;
})(this);
