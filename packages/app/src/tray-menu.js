'use strict';

const folderNames = require('./renderer/folder-names');
const menuOrder = require('./renderer/menu-order');
const strings = require('./strings');

// The menu bar menu, kept apart from Electron so its contents can be tested
// without a running app. The items named after a screen carry that screen's
// name in the window's language, passed in as `screens`; everything else is
// English in every locale, and folder names are the person's own.

const PLACE_NAMES = {
  desktop: 'Desktop',
  documents: 'Documents',
  downloads: 'Downloads',
  home: 'Home',
  icloud: 'iCloud Drive',
  onedrive: 'OneDrive',
  gdrive: 'Google Drive',
  dropbox: 'Dropbox',
  disk: 'Macintosh HD',
};

function folderItem(folder, actions) {
  return {
    label: folderNames.shownName(folder, PLACE_NAMES),
    sublabel: folder.available ? folderNames.whereLine(folder, PLACE_NAMES) : 'Not connected',
    toolTip: folder.path,
    enabled: folder.available,
    click: () => actions.open(folder),
  };
}

// Saved folders sit in their own submenu so the top level stays short. A
// folder that cannot be reached is shown but cannot be chosen. Groups become
// headings inside that one submenu rather than submenus of their own, so any
// folder is still two clicks away; a group with no folders is left out.
// The proxy tunnel gets one submenu with its state and a switch, shown only
// once it is installed.
function tunnelMenu(tunnel, actions) {
  const { status, labels } = tunnel;
  const state = {
    on: labels.tunnelMenuOn,
    waiting: labels.tunnelMenuWaiting,
    problem: labels.tunnelMenuProblem,
    stopped: labels.tunnelMenuProblem,
  }[status.enabled ? status.state : 'off'] || labels.tunnelMenuOff;
  return {
    label: labels.tunnelMenu,
    submenu: [
      { label: `${status.enabled && status.state === 'on' ? '● ' : ''}${state}`, enabled: false },
      status.enabled
        ? { label: labels.tunnelTurnOff, click: () => actions.tunnel(false) }
        : { label: labels.tunnelTurnOn, click: () => actions.tunnel(true) },
    ],
  };
}

// `entries` is the menu's own part, in order, as chosen in Settings: a screen
// as "screen:<id>", or one of the "folders" and "tunnel" submenus. An entry
// with nothing behind it, such as the tunnel before it is installed or a
// screen this build lacks, is skipped. Opening the window, Settings and Quit
// always close the menu.
function template(folders, groups, actions, appName, screens = strings.nav, tunnel = null, entries = menuOrder.DEFAULT_TRAY) {
  const items = folders.filter((folder) => !folder.group).map((folder) => folderItem(folder, actions));
  for (const group of groups) {
    const members = folders.filter((folder) => folder.group === group.name);
    if (members.length === 0) continue;
    if (items.length > 0) items.push({ type: 'separator' });
    items.push({ label: group.name, type: 'header' });
    for (const folder of members) items.push(folderItem(folder, actions));
  }
  if (items.length === 0) items.push({ label: 'No folders yet', enabled: false });

  function entry(id) {
    if (id === 'folders') {
      return {
        label: screens.folders,
        submenu: [
          ...items,
          { type: 'separator' },
          { label: 'Add Folder…', click: () => actions.add() },
          { label: 'Edit Folders…', click: () => actions.edit() },
        ],
      };
    }
    if (id === 'tunnel') return tunnel ? tunnelMenu(tunnel, actions) : null;
    const screen = id.startsWith('screen:') ? id.slice(7) : null;
    if (screen && screens[screen]) return { label: screens[screen], click: () => actions.screen(screen) };
    return null;
  }

  const own = entries.map(entry).filter(Boolean);
  return [
    ...own,
    ...(own.length > 0 ? [{ type: 'separator' }] : []),
    { label: `Open ${appName}`, click: () => actions.window() },
    { label: 'Settings…', click: () => actions.settings() },
    { label: 'Quit', role: 'quit' },
  ];
}

module.exports = { template, tunnelMenu, PLACE_NAMES };
