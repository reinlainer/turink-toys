'use strict';

const path = require('path');
const fs = require('fs');
const { app, BrowserWindow, Tray, Menu, Notification, ipcMain, dialog, powerMonitor, shell, nativeImage, nativeTheme } = require('electron');
const core = require('@turink/core');
const watcher = require('./watcher');
const appMenu = require('./menu');
const updates = require('./updates');
const UI_STRINGS = require('./strings');
const trayMenu = require('./tray-menu');
const menuOrder = require('./renderer/menu-order');
const images = require('./images');
const files = require('./files');
const { createViewer } = require('./viewer-window');
const helperWatcher = require('./helper-watcher');
const createClaudes = require('./claudes').create;

const ASSETS = path.join(__dirname, '..', 'assets', 'generated');

// Running from source, app.getVersion() reports Electron's own version because
// there is no application package.json above it. Reading ours directly gives
// the same answer in both cases.
const VERSION = require('../package.json').version;

const { registry, execute, journal, i18n, settings, present } = core;
const { validateInput } = require('@turink/core/src/kernel/manifest');
const { hasFullDiskAccess } = require('@turink/core/src/kernel/access');
const lidAccess = require('@turink/core/src/tasks/power/lid-access');
const { execFile } = require('child_process');
const { Worker } = require('worker_threads');
const execFileAsync = require('util').promisify(execFile);

// The identifier and the executable stay hyphenated because a command is typed
// and a bundle is addressed by it. What a person reads is written out in full.
const DISPLAY_NAME = 'Turink Toys';

// Running from source, Electron names the application after its own binary.
// Setting the name here is what puts the product in the About panel instead of
// "Electron"; the menu bar title comes from the bundle and needs a real build.
app.setName(DISPLAY_NAME);

// Schemes have to be declared before the app is ready.
images.registerSchemes();

let locale = 'en';

let mainWindow = null;
let aboutWindow = null;
let tray = null;
let updateAvailable = null;
const localRuns = new Set();

// The window calls the same core functions the command line does. Nothing here
// reimplements a task, so a safety gate cannot be bypassed by using the app
// instead of the terminal.

function createWindow() {
  if (mainWindow) {
    mainWindow.show();
    mainWindow.focus();
    return mainWindow;
  }

  mainWindow = new BrowserWindow({
    width: 1120,
    height: 760,
    minWidth: 820,
    minHeight: 580,
    titleBarStyle: 'hiddenInset',
    // Matches the page's own window colour so no flash shows before it paints.
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#17191c' : '#f4f5f7',
    icon: path.join(ASSETS, 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  mainWindow.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  mainWindow.on('closed', () => {
    mainWindow = null;
  });
  return mainWindow;
}

function send(channel, payload) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send(channel, payload);
  }
}

const HOMEPAGE = 'https://turink.com';
const SOURCE = 'https://github.com/reinlainer/turink-toys';

// Electron's built-in About panel takes plain text only, so it cannot carry a
// link anyone can follow. A small window of our own can.
function openAbout() {
  if (aboutWindow && !aboutWindow.isDestroyed()) {
    aboutWindow.show();
    aboutWindow.focus();
    return;
  }

  aboutWindow = new BrowserWindow({
    width: 340,
    height: 420,
    resizable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    titleBarStyle: 'hiddenInset',
    backgroundColor: '#ffffff',
    parent: mainWindow && !mainWindow.isDestroyed() ? mainWindow : undefined,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  aboutWindow.setMenu(null);
  aboutWindow.loadFile(path.join(__dirname, 'renderer', 'about.html'));
  aboutWindow.on('closed', () => {
    aboutWindow = null;
  });
}

// ---------------------------------------------------------------- login item

// macOS registers the running bundle as the login item. Run from source, that
// bundle is Electron itself, so the setting is offered only in a built app.
function loginItem() {
  if (!app.isPackaged) return { available: false, enabled: false, needsApproval: false };
  const { openAtLogin, status } = app.getLoginItemSettings();
  return { available: true, enabled: openAtLogin, needsApproval: status === 'requires-approval' };
}

function setLoginItem(enabled) {
  if (app.isPackaged) app.setLoginItemSettings({ openAtLogin: enabled });
  const state = loginItem();
  send('login:changed', state);
  return state;
}

// ---------------------------------------------------------------- tray

// The tray opens the screens, saved folders and proxy tunnel chosen in
// Settings, then the window where it was left, Settings itself, and quits.
// Status and running tasks live in the window. Its contents are built in
// tray-menu.js.

async function savedFolders() {
  try {
    const outcome = await execute.runTask('folders.list', {}, { source: 'app', ephemeral: true });
    return outcome.result;
  } catch {
    return { folders: [], groups: [] };
  }
}

// A notification that answers a click is kept until it is gone, because one
// nothing refers to can be collected before anyone clicks it.
const shownNotices = new Set();

function notify(body, { title = DISPLAY_NAME, onClick } = {}) {
  if (!Notification.isSupported()) return;
  const notice = new Notification({ title, body, silent: true });
  if (onClick) {
    shownNotices.add(notice);
    notice.on('click', onClick);
    for (const end of ['click', 'close', 'failed']) notice.on(end, () => shownNotices.delete(notice));
  }
  notice.show();
}

// Folders arrive from the Add dialog or from a drop on the menu bar icon. Each
// goes through folders.add so the command line would accept the same paths.
async function addFolders(paths) {
  const t = (key, fallback, params) => i18n.t(locale, key, fallback, params);
  const added = [];
  let skipped = 0;
  for (const target of paths) {
    try {
      const outcome = await execute.runTask('folders.add', { path: target }, { source: 'app', ephemeral: true });
      if (outcome.result.added) added.push(path.basename(outcome.result.path));
      else skipped += 1;
    } catch {
      skipped += 1;
    }
  }
  foldersChanged();
  if (added.length === 1) notify(t('notify.folderAdded', 'Added {name} to Folders.', { name: added[0] }));
  else if (added.length > 1) notify(t('notify.foldersAdded', 'Added {count} folders to Folders.', { count: added.length }));
  else if (skipped > 0) notify(t('notify.folderNotAdded', 'Nothing was added. Only folders not already in the list can be added.'));
}

async function pickFolders() {
  const picked = await dialog.showOpenDialog({ properties: ['openDirectory', 'multiSelections', 'createDirectory'] });
  if (!picked.canceled) await addFolders(picked.filePaths);
}

// A window that is open switches screens; a new one opens on the screen
// remembered as the last, which is how the renderer picks where to start.
function showScreen(id) {
  if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.webContents.isLoading()) {
    createWindow();
    send('screen:show', id);
    return;
  }
  settings.set('lastTask', `screen:${id}`);
  createWindow();
}

async function openFolder(folder) {
  const error = await shell.openPath(folder.path);
  if (error) notify(i18n.t(locale, 'notify.folderOpenFailed', 'Could not open {name}.', { name: folder.name }));
}

async function tunnelStatus() {
  try {
    const outcome = await execute.runTask('tunnel.status', {}, { source: 'app', ephemeral: true });
    return outcome.result;
  } catch {
    return null;
  }
}

async function switchTunnel(on) {
  try {
    await execute.runTask('tunnel.enable', on ? {} : { off: true }, { source: 'app', ephemeral: true });
  } catch {
    // The window shows the reason; the menu just reflects the state below.
  }
  refreshTray();
}

// The daemon rewrites its status file on every change and every ten seconds.
// The menu is rebuilt when the state differs, and a drop to "problem" is
// announced because the person may be relying on the tunnel at that moment.
let tunnelState = null;
function watchTunnel() {
  const statusFile = '/Library/Application Support/turink-toys/tunnel/status.json';
  fs.watchFile(statusFile, { interval: 3000 }, async () => {
    const status = await tunnelStatus();
    const state = status ? status.state : null;
    if (state === tunnelState) return;
    if (state === 'problem' && tunnelState === 'on') {
      const t = (key, fallback) => i18n.t(locale, key, fallback);
      notify(`${t('ui.other.tunnelProblemTitle', 'No internet')} — ${t('ui.other.tunnelProblemBody', '')}`);
    }
    tunnelState = state;
    refreshTray();
  });
}

async function buildTrayMenu() {
  const { folders, groups } = await savedFolders();
  const tunnel = await tunnelStatus();
  return Menu.buildFromTemplate(
    trayMenu.template(
      folders,
      groups,
      {
        open: (folder) => openFolder(folder),
        add: () => pickFolders(),
        edit: () => showScreen('folders'),
        screen: (id) => showScreen(id),
        window: () => createWindow(),
        settings: () => showScreen('settings'),
        tunnel: (on) => switchTunnel(on),
      },
      DISPLAY_NAME,
      buildUiStrings().nav,
      tunnel && tunnel.installed ? { status: tunnel, labels: buildUiStrings().other } : null,
      trayEntries()
    )
  );
}

// The menu's own part as saved in Settings. Every screen with a name can be
// offered; the window decides which of them exist in this build.
function trayEntries() {
  return menuOrder.trayEntries(settings.get('menu.tray', null), menuOrder.trayCandidates(Object.keys(UI_STRINGS.nav)));
}

async function refreshTray() {
  if (!tray) return;
  tray.setContextMenu(await buildTrayMenu());
}

// The list can change in the window, from the menu, or from the command line,
// so every change ends here: the menu is rebuilt and an open window reloads.
function foldersChanged() {
  refreshTray();
  send('folders:changed');
}

function createTray() {
  // A template image lets macOS invert the mark for a light or dark menu bar
  // and dim it when the application is not frontmost. Naming the file
  // "Template" is what switches that behaviour on.
  const icon = nativeImage.createFromPath(path.join(ASSETS, 'trayTemplate.png'));
  icon.setTemplateImage(true);
  tray = new Tray(icon);
  tray.setToolTip(DISPLAY_NAME);
  refreshTray();
  watchTunnel();

  // Dropping folders from Finder onto the icon saves them without opening
  // anything. Files are not folders and are left out.
  tray.on('drop-files', (event, files) => {
    const folders = files.filter((file) => {
      try {
        return fs.statSync(file).isDirectory();
      } catch {
        return false;
      }
    });
    if (folders.length === 0) {
      notify(i18n.t(locale, 'notify.onlyFolders', 'Only folders can be added.'));
      return;
    }
    addFolders(folders);
  });
}

// The command line and agents write the same settings file. Watching it keeps
// the menu in step with them, and watching /Volumes greys out a folder on a
// disk the moment it is ejected.
function watchFolderSources() {
  const current = () => JSON.stringify([settings.get('folders', []), settings.get('folderGroups', [])]);
  let last = current();
  fs.watchFile(settings.FILE, { interval: 1500 }, () => {
    const now = current();
    if (now === last) return;
    last = now;
    foldersChanged();
  });
  try {
    fs.watch('/Volumes', () => foldersChanged());
  } catch {
    // Without /Volumes there are no external disks to follow.
  }
}

function buildMenu() {
  appMenu.build(
    (key, fallback, params) => i18n.t(locale, key, fallback, params),
    () => createWindow(),
    () => openAbout(),
    {
      sidebarCollapsed: settings.get('sidebarCollapsed', false) === true,
      onToggleSidebar: toggleSidebar,
      onSettings: () => showScreen('settings'),
    }
  );
}

// The window owns the sidebar while it is open, so the menu asks it to switch
// and it reports back through sidebar:set. With no window the setting itself
// changes, and the next window opens with it.
function toggleSidebar() {
  if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.webContents.isLoading()) {
    send('sidebar:toggle');
    return;
  }
  settings.set('sidebarCollapsed', settings.get('sidebarCollapsed', false) !== true);
  buildMenu();
}

// ---------------------------------------------------------------- ipc

function taskPayload() {
  return registry.all().map((task) => {
    const shown = i18n.localizeTask(task, locale);
    return {
      id: task.id,
      domain: task.domain,
      title: shown.title,
      summary: shown.summary,
      whenToUse: shown.whenToUse,
      risk: task.risk,
      cost: task.cost,
      input: shown.input,
      accepts: task.accepts,
      examples: task.examples,
    };
  });
}

ipcMain.handle('tasks:list', () => taskPayload());

ipcMain.handle('i18n:strings', () => ({
  locale,
  available: i18n.available(),
  ui: buildUiStrings(),
  lastTask: settings.get('lastTask', null),
  sidebarCollapsed: settings.get('sidebarCollapsed', false) === true,
}));

ipcMain.handle('sidebar:set', (event, collapsed) => {
  settings.set('sidebarCollapsed', collapsed === true);
  buildMenu();
  return collapsed === true;
});

// The sidebar order and the menu bar entries, each saved as a list of names or
// left out for the built-in arrangement. What the lists may hold is settled
// by menu-order.js when they are read, so a list saved by another version
// cannot break either menu.
const MENU_KEYS = { sidebar: 'menu.sidebar', tray: 'menu.tray' };

ipcMain.handle('menu:get', async () => {
  const tunnel = await tunnelStatus();
  return {
    sidebar: settings.get(MENU_KEYS.sidebar, null),
    tray: settings.get(MENU_KEYS.tray, null),
    tunnelInstalled: Boolean(tunnel && tunnel.installed),
  };
});

ipcMain.handle('menu:set', (event, { which, list }) => {
  if (!MENU_KEYS[which]) return null;
  const value = Array.isArray(list) ? list.filter((id) => typeof id === 'string') : null;
  settings.set(MENU_KEYS[which], value);
  if (which === 'tray') refreshTray();
  return value;
});

ipcMain.handle('i18n:set', (event, next) => {
  locale = i18n.normalize(next);
  settings.set('locale', locale);
  buildMenu();
  refreshTray();
  return { locale, ui: buildUiStrings(), tasks: taskPayload() };
});

// Mirrors the English tree with each leaf resolved in the active locale.
function localizeTree(node, prefix) {
  const out = {};
  for (const [key, value] of Object.entries(node)) {
    const path = `${prefix}.${key}`;
    out[key] = typeof value === 'string' ? i18n.t(locale, path, value) : localizeTree(value, path);
  }
  return out;
}

// The window renders no English literals of its own. Every label it draws comes
// from here, so adding a language is a locale file rather than a sweep through
// the markup.
function buildUiStrings() {
  const ui = localizeTree(UI_STRINGS, 'ui');

  ui.domain = {};
  for (const domain of new Set(registry.all().map((task) => task.domain))) {
    ui.domain[domain] = i18n.t(locale, `domain.${domain}`, domain);
  }
  return ui;
}

// Every run a window starts goes through a worker thread, so a task that walks
// a large tree cannot freeze the window while it works. Resolves with the
// outcome, or rejects with { error, payload, runId } as the core reported it.
function runInWorker(taskId, input, options, hooks = {}) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(path.join(__dirname, 'task-worker.js'), {
      workerData: { taskId, input, options },
    });
    let settled = false;
    worker.on('message', (message) => {
      if (message.type === 'start' && hooks.onStart) hooks.onStart(message.runId);
      else if (message.type === 'event' && hooks.onEvent) hooks.onEvent(message.record);
      else if (message.type === 'done') {
        settled = true;
        resolve(message.outcome);
      } else if (message.type === 'error') {
        settled = true;
        reject(message);
      }
    });
    worker.on('error', (err) => {
      settled = true;
      reject({ error: { code: 'FAILED', message: err.message, retryable: false } });
    });
    worker.on('exit', (code) => {
      if (!settled) reject({ error: { code: 'FAILED', message: `The task stopped unexpectedly (${code}).`, retryable: false } });
    });
  });
}

// Runs a task in this app's own process, as the person using it.
async function runHere(taskId, input, confirm) {
  try {
    const outcome = await runInWorker(
      taskId,
      input,
      { source: 'app', confirm: confirm || null },
      {
        onStart: (runId) => {
          localRuns.add(runId);
          send('run:started', { runId, taskId });
        },
        onEvent: (record) => send('run:event', record),
      }
    );
    return {
      ok: true,
      ...outcome,
      shown: present.present(
        registry.get(taskId),
        outcome.result,
        (key, fallback, params) => i18n.t(locale, key, fallback, params)
      ),
    };
  } catch (failure) {
    return {
      ok: false,
      error: i18n.localizeError(failure.error, locale),
      plan: failure.payload?.plan || null,
      runId: failure.runId || null,
    };
  }
}

ipcMain.handle('task:run', (event, { taskId, input, confirm }) => runHere(taskId, input, confirm));

// Resolves a field's declared option source. The referenced task runs through
// the same core as everything else, so the choices a person sees are the ones
// the command would accept, not a second list kept in step by hand.
ipcMain.handle('options:load', async (event, source) => {
  try {
    if (source.runs) {
      return journal
        .list({ limit: 40 })
        .filter((run) => run.task === source.runs && run.status === 'ok')
        .map((run) => {
          const events = journal.read(run.run) || [];
          const end = events.find((e) => e.event === 'run.end');
          const result = end && end.result;
          if (!result || !result.restorable) return null;
          return {
            value: run.run,
            label: new Date(run.startedAt).toLocaleString(),
            note: `${result.freedReadable || ''} (${(result.trashed || []).length})`,
          };
        })
        .filter(Boolean);
    }

    const outcome = await execute.runTask(source.task, {}, { source: 'app', ephemeral: true });
    const list = outcome.result[source.list] || [];
    // Catalogue entries are data rather than interface text, so their names
    // are translated here by slug where a translation exists.
    return list.map((entry) => {
      const value = entry[source.value];
      return {
        value,
        label: i18n.t(locale, `target.${value}.name`, entry[source.label] ?? value),
        group: source.group ? entry[source.group] : null,
        badge: source.badge ? entry[source.badge] : null,
        note: source.note ? i18n.t(locale, `target.${value}.note`, entry[source.note]) : null,
      };
    });
  } catch {
    return [];
  }
});

ipcMain.handle('dialog:pick', async (event, { directory }) => {
  const picked = await dialog.showOpenDialog({
    properties: directory
      ? ['openDirectory', 'multiSelections']
      : ['openFile', 'openDirectory', 'multiSelections'],
  });
  return picked.canceled ? [] : picked.filePaths;
});

ipcMain.handle('about:info', () => ({
  name: DISPLAY_NAME,
  version: VERSION,
  platform: `${process.platform === 'darwin' ? 'macOS' : process.platform} ${process.arch}`,
  tagline: i18n.t(
    locale,
    'about.tagline',
    'macOS utilities that people and AI agents drive through the same core.'
  ),
  labels: {
    homepage: i18n.t(locale, 'about.homepage', 'Homepage'),
    source: i18n.t(locale, 'about.source', 'Source'),
  },
  license: i18n.t(locale, 'about.license', 'MIT licensed. Free and open source.'),
  homepage: HOMEPAGE,
  source: SOURCE,
  update: updateAvailable
    ? {
        version: updateAvailable.version,
        label: i18n.t(locale, 'update.available', 'Version {version} is available', {
          version: updateAvailable.version,
        }),
        command: 'brew upgrade --cask turink-toys',
      }
    : null,
  icon: nativeImage
    .createFromPath(path.join(ASSETS, 'icon.png'))
    .resize({ width: 176, height: 176 })
    .toDataURL(),
}));

ipcMain.handle('shell:external', (event, url) => {
  // Only the two addresses this application owns are ever opened, so a page
  // cannot turn this into a way to launch arbitrary links.
  if (url === HOMEPAGE || url === SOURCE) shell.openExternal(url);
});

// System Settings panes a screen links to, by name, for the same reason. The
// display sleep timer lives under Lock Screen.
const SETTINGS_PANES = {
  display: 'x-apple.systempreferences:com.apple.Lock-Screen-Settings.extension',
  accessibility: 'x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility',
  fullDisk: 'x-apple.systempreferences:com.apple.preference.security?Privacy_AllFiles',
  automation: 'x-apple.systempreferences:com.apple.preference.security?Privacy_Automation',
};

// Asked of the window's own process, which is the one macOS checks when the
// app moves another app's data, so the answer matches what a removal will meet.
ipcMain.handle('access:fullDisk', () => hasFullDiskAccess());

// The mail account is entered here and nowhere else. The password goes from
// the window straight to the keychain, after the server has accepted it, and
// no task, journal or agent ever receives it.
ipcMain.handle('mail:account', () => ({ account: core.mail.keychain.describe() }));

ipcMain.handle('mail:save', async (event, form) => {
  const { keychain, client, smtp } = core.mail;
  const text = (key) => String(form?.[key] ?? '').trim();
  // Sending is optional: an empty SMTP server leaves it off.
  const sending = text('smtpServer') ? { server: text('smtpServer'), port: text('smtpPort') || '25', from: text('from') } : null;
  const account = { server: text('server'), port: text('port') || '143', user: text('user'), password: String(form?.password ?? ''), smtp: sending };
  const problem = keychain.check(account);
  if (problem) return { ok: false, ...problem };
  account.port = Number(account.port);
  if (sending) sending.port = Number(sending.port);
  if (form.skipCheck !== true) {
    // Both servers are tried at once; when both fail, reading is reported.
    const checks = [['imap', client.verify], ['smtp', sending && smtp.verify]].filter(([, check]) => check);
    const outcomes = await Promise.allSettled(checks.map(([, check]) => check(account, { timeout: 15000 })));
    const failed = outcomes.findIndex((outcome) => outcome.status === 'rejected');
    if (failed >= 0) {
      const payload = core.errors.toPayload(outcomes[failed].reason);
      return { ok: false, part: checks[failed][0], code: payload.code, message: i18n.localizeError(payload, locale).message };
    }
  }
  return keychain.save(account) ? { ok: true } : { ok: false, code: 'NOT_SAVED' };
});

ipcMain.handle('mail:remove', () => ({ removed: core.mail.keychain.remove() }));

ipcMain.handle('shell:settings', (event, pane) => {
  if (Object.hasOwn(SETTINGS_PANES, pane)) shell.openExternal(SETTINGS_PANES[pane]);
});

// Reading state a screen shows, such as the application list or the power
// settings, is not something a person did, so it leaves no journal entry. Nor
// is editing a preference such as the folder list. The core only honours this
// for read-only and preference tasks.
ipcMain.handle('task:peek', async (event, { taskId, input }) => {
  try {
    const outcome = await runInWorker(taskId, input || {}, { source: 'app', ephemeral: true });
    if (registry.get(taskId).preference) {
      refreshTray();
      syncClipboard();
    }
    return { ok: true, ...outcome };
  } catch (failure) {
    return { ok: false, error: i18n.localizeError(failure.error, locale) };
  }
});

ipcMain.handle('login:get', () => loginItem());
ipcMain.handle('login:set', (event, enabled) => setLoginItem(Boolean(enabled)));

ipcMain.handle('runs:list', () => journal.list({ limit: 30 }));

// The task that undoes each undoable one.
const UNDO_TASK = { 'disk.clean': 'disk.restore', 'apps.uninstall': 'apps.restore', 'apps.cleanup': 'apps.restore' };

function runResult(runId) {
  const end = (journal.read(runId) || []).find((e) => e.event === 'run.end');
  return end && end.result;
}

// Completed runs of a task whose result can still be undone, newest first, with
// what a list row needs to describe them. A run already put back by a later
// restore is left out, so the list only offers what is still in the Trash.
ipcMain.handle('runs:undoable', (event, taskId) => {
  // The whole journal, which is pruned after thirty days, rather than the
  // latest few runs: a cleanup still in the Trash must not drop off the list
  // just because many other runs happened since. Reading it takes milliseconds.
  const runs = journal.list({ limit: Infinity });
  const undone = new Set(
    runs
      .filter((run) => run.task === UNDO_TASK[taskId] && run.status === 'ok')
      .map((run) => (runResult(run.run) || {}).sourceRun)
      .filter(Boolean)
  );
  return runs
    .filter((run) => run.task === taskId && (run.status === 'ok' || run.status === 'partial'))
    .filter((run) => !undone.has(run.run))
    .map((run) => {
      const result = runResult(run.run);
      if (!result || !result.restorable) return null;
      return {
        run: run.run,
        startedAt: run.startedAt,
        count: (result.trashed || []).length,
        bytes: result.freedBytes || 0,
        apps: result.apps || null,
        names: (result.trashed || []).map((item) => item.slug || item.app).filter(Boolean),
      };
    })
    .filter(Boolean)
    .slice(0, 8);
});

const iconCache = new Map();
ipcMain.handle('apps:icon', async (event, appPath) => {
  if (typeof appPath !== 'string' || !appPath.endsWith('.app')) return null;
  if (iconCache.has(appPath)) return iconCache.get(appPath);
  try {
    // The Quick Look thumbnail of a bundle is its own icon. app.getFileIcon
    // returns the generic application icon for every bundle, and its 'large'
    // size crashes Electron 44. 64 pixels is the 32-point row at 2x.
    const image = await nativeImage.createThumbnailFromPath(appPath, { width: 64, height: 64 });
    const url = image.isEmpty() ? null : image.toDataURL();
    iconCache.set(appPath, url);
    return url;
  } catch {
    return null;
  }
});

// The few tasks that change system settings need root. The window cannot host
// sudo, so the command line runs under macOS's own administrator prompt. Only
// tasks listed here can go this way, and their input is validated against the
// manifest before anything is put on a command line.
const ELEVATED = new Set(['power.lid', 'power.lid-access', 'tunnel.install', 'tunnel.uninstall']);

function shellQuote(value) {
  return `'${String(value).replace(/'/g, `'\\''`)}'`;
}

ipcMain.handle('task:runElevated', async (event, { taskId, input }) => {
  const task = registry.get(taskId);
  const t = (key, fallback, params) => i18n.t(locale, key, fallback, params);
  if (!ELEVATED.has(taskId)) {
    return { ok: false, error: { code: 'FAILED', message: `${taskId} does not run with administrator rights.` } };
  }

  // Once power.lid-access is granted the lid switch needs no prompt: the task
  // runs here and switches through sudo without a password. If that rule turns
  // out not to work, the administrator prompt below takes over as before.
  if (taskId === 'power.lid' && lidAccess.state() === 'granted') {
    const here = await runHere(taskId, input);
    if (here.ok || here.error?.code !== 'NEEDS_PRIVILEGE') return here;
  }

  // The tunnel's settings file and the lid access belong to the person running
  // the app, which the root process cannot tell on its own.
  if (taskId === 'tunnel.install' || taskId === 'power.lid-access') input = { ...(input || {}), owner: process.getuid() };

  let checked;
  try {
    checked = validateInput(task, input || {});
  } catch (err) {
    return { ok: false, error: i18n.localizeError(err.toJSON ? err.toJSON() : { code: 'FAILED', message: err.message }, locale) };
  }

  const args = [taskId];
  for (const [name, value] of Object.entries(checked)) {
    args.push(`--${name.replace(/[A-Z]/g, (ch) => '-' + ch.toLowerCase())}=${value}`);
  }
  args.push('--json');

  const cli = path.join(__dirname, '..', '..', 'cli', 'src', 'main.js');
  const command = `ELECTRON_RUN_AS_NODE=1 ${[process.execPath, cli, ...args].map(shellQuote).join(' ')}`;
  const script = `do shell script "${command.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}" with administrator privileges`;

  try {
    const { stdout } = await execFileAsync('/usr/bin/osascript', ['-e', script]);
    const line = stdout.trim().split('\n').pop();
    const outcome = JSON.parse(line);
    if (outcome.status === 'error' || outcome.error) {
      return { ok: false, error: i18n.localizeError(outcome.error, locale) };
    }
    return { ok: true, ...outcome, shown: present.present(task, outcome.result, t) };
  } catch (err) {
    const message = String(err.stderr || err.message);
    if (message.includes('-128')) return { ok: false, cancelled: true };
    // A failed run still prints its JSON before exiting non-zero.
    const line = String(err.stdout || '').trim().split('\n').pop();
    try {
      const outcome = JSON.parse(line);
      if (outcome.error) return { ok: false, error: i18n.localizeError(outcome.error, locale) };
    } catch {
      // Not JSON; report the raw message below.
    }
    return { ok: false, error: { code: 'FAILED', message: message.trim() } };
  }
});
ipcMain.handle('settings:lastTask', (event, taskId) => {
  if (taskId) settings.set('lastTask', taskId);
  return settings.get('lastTask', null);
});
ipcMain.handle('runs:read', (event, runId) => journal.read(runId));
ipcMain.handle('shell:reveal', (event, target) => shell.showItemInFolder(target));

// Handing files to Finder and other apps. The window the request came from is
// where a menu opens and where a drag starts.
const senderWindow = (event) => BrowserWindow.fromWebContents(event.sender);
ipcMain.handle('files:reveal', (event, paths) => files.reveal(paths));
ipcMain.handle('files:copy', (event, paths) => files.copyFiles(paths));
ipcMain.handle('files:copyPaths', (event, paths) => files.copyPaths(paths));
ipcMain.handle('files:share', (event, { paths, at }) => files.share(senderWindow(event), paths, at));
ipcMain.handle('files:menu', (event, { entries, at }) => files.popupMenu(senderWindow(event), entries, at));
ipcMain.on('files:drag', (event, paths) => {
  files.startDrag(event.sender, paths, path.join(ASSETS, 'icon.png')).catch(() => {});
});

// ---------------------------------------------------------------- images

// A folder opens on the Images screen of the main window and a photo opens in
// the viewer, whether it arrives from Finder, the quick action or the screen.

const viewer = createViewer({
  preload: path.join(__dirname, 'preload.js'),
  page: path.join(__dirname, 'renderer', 'viewer.html'),
  settings,
  onClosed: (file) => send('viewer:closed', file),
});

let imagesFolder = null;
let appReady = false;
const openQueue = [];

async function folderImages(folder) {
  try {
    const outcome = await execute.runTask('images.list', { folder }, { source: 'app', ephemeral: true });
    return outcome.result.images.map((image) => image.path);
  } catch {
    return [];
  }
}

async function routeOpen(target) {
  let stat;
  try {
    stat = fs.statSync(target);
  } catch {
    return;
  }
  if (stat.isDirectory()) {
    imagesFolder = target;
    if (mainWindow && !mainWindow.webContents.isLoading()) send('images:show', target);
    showScreen('images');
    return;
  }
  if (!core.images.isMedia(target)) return;
  const list = await folderImages(path.dirname(target));
  viewer.open(target, list.includes(target) ? list : [target]);
}

// macOS delivers files opened from Finder through this event, possibly before
// the app is ready, so they wait until the windows can be made.
app.on('open-file', (event, target) => {
  event.preventDefault();
  if (appReady) routeOpen(target);
  else openQueue.push(target);
});

// The bundle this copy runs from, so "make the default photo app" names this
// very app: a development build and a release build have different ids.
// Running from source there is no bundle of ours, and the release id is used.
function bundleId() {
  const plist = path.resolve(process.execPath, '..', '..', 'Info.plist');
  try {
    const match = /<key>CFBundleIdentifier<\/key>\s*<string>([^<]+)<\/string>/.exec(fs.readFileSync(plist, 'utf8'));
    return match && match[1].startsWith('toys.turink.app') ? match[1] : null;
  } catch {
    return null;
  }
}

ipcMain.handle('images:initial', () => {
  const home = app.getPath('home');
  const folder = imagesFolder || settings.get('images.lastFolder', null) || path.join(home, 'Pictures');
  imagesFolder = null;
  return { folder, home, appId: bundleId() };
});
ipcMain.handle('images:remember', (event, folder) => settings.set('images.lastFolder', folder));
const VIEW = { wheel: 'nav', windowSize: 'first', names: false };
ipcMain.handle('images:view', () => ({ ...VIEW, ...settings.get('images.view', {}) }));
ipcMain.handle('images:setView', (event, view) => {
  const next = { ...VIEW, ...settings.get('images.view', {}), ...view };
  settings.set('images.view', next);
  for (const win of BrowserWindow.getAllWindows()) win.webContents.send('images:view', next);
  return next;
});

ipcMain.handle('images:facts', (event, file) => images.facts(file));
ipcMain.handle('images:photo', (event, { file, wanted }) => images.photo(file, wanted));
// A video the player cannot decode, such as ProRes, opens in the app macOS
// would use. Only files the Images screen shows are passed on.
ipcMain.handle('images:openDefault', (event, file) => {
  if (typeof file !== 'string' || !path.isAbsolute(file) || !core.images.isMedia(file)) return 'refused';
  return shell.openPath(file);
});
ipcMain.handle('viewer:open', (event, { file, list, compare }) => viewer.open(file, list && list.length ? list : [file], compare));
ipcMain.handle('viewer:shown', (event, { file, width, height }) => viewer.shown(file, { width, height }));
ipcMain.handle('viewer:waiting', () => viewer.waiting());
ipcMain.handle('viewer:compare', (event, { photos, fresh }) => viewer.compare(photos, fresh));
ipcMain.handle('viewer:compareEnd', (event, { file, size }) => viewer.compareEnd(file, size));
ipcMain.handle('viewer:chrome', (event, visible) => viewer.showButtons(visible));
ipcMain.handle('viewer:fullscreen', () => viewer.toggleFullScreen());
ipcMain.handle('viewer:close', () => viewer.close());

// The folder on screen is watched so a screenshot saved into it appears
// without a manual refresh. Changes arrive in bursts, so they are gathered.
let folderWatch = null;
let folderTimer = null;
ipcMain.handle('images:watch', (event, folder) => {
  if (folderWatch) folderWatch.close();
  folderWatch = null;
  if (!folder) return;
  try {
    folderWatch = fs.watch(folder, () => {
      clearTimeout(folderTimer);
      folderTimer = setTimeout(() => send('images:changed', folder), 300);
    });
    folderWatch.on('error', () => {});
  } catch {
    // A folder that cannot be watched is still shown; it just will not refresh.
  }
});

// ---------------------------------------------------------------- clipboard

// Collection runs while the app is open and the setting is on. The setting can
// change from the window or the command line, so both end in syncClipboard.
const clipboardWatch = helperWatcher.create({
  binary: core.clipboard.HELPER.binary,
  args: ['watch', '--dir', core.clipboard.FOLDER],
});

function syncClipboard() {
  clipboardWatch.set(core.clipboard.collecting());
}

// New images, removals and restores all change the folder, whoever made them.
function watchClipboardFolder() {
  let timer = null;
  try {
    fs.mkdirSync(core.clipboard.FOLDER, { recursive: true });
    fs.watch(core.clipboard.FOLDER, () => {
      clearTimeout(timer);
      timer = setTimeout(() => send('clipboard:changed'), 200);
    }).on('error', () => {});
  } catch {
    // Without the folder the screen still lists what it can; it just will not refresh.
  }
  fs.watchFile(settings.FILE, { interval: 1500 }, syncClipboard);
}

app.on('will-quit', () => clipboardWatch.stop());

// ---------------------------------------------------------------- claudes

// The Claudes are followed here rather than in the window, so signing in from a
// mail works with the window closed.
const claudes = createClaudes({
  core,
  idleSeconds: () => powerMonitor.getSystemIdleTime(),
  onChange: (snapshot) => send('claude:changed', snapshot),
  onNotice({ id, name, code }) {
    const { signedIn, problems } = buildUiStrings().claude;
    // What the window can mend opens the window; the rest is in that Claude.
    const inClaude = code === 'SIGNED_IN' || code === 'NOT_SIGNED_IN';
    notify(code === 'SIGNED_IN' ? signedIn : problems[code], { title: name, onClick: () => (inClaude ? claudes.open(id) : showScreen('claude')) });
  },
});

const claudeWatch = helperWatcher.create({
  binary: core.claude.windows.HELPER.binary,
  args: ['watch'],
  onMessage: (listing) => claudes.update(listing),
});

app.on('will-quit', () => {
  claudeWatch.stop();
  claudes.stop();
});

// Only the main window is answered. A password travels in with claude:save and
// none ever travels back.
for (const [channel, answer] of Object.entries({
  'claude:state': () => claudes.snapshot(),
  'claude:refresh': () => claudes.refresh(),
  'claude:open': (id) => claudes.open(id),
  'claude:openAll': () => claudes.openAll(),
  'claude:retry': (id) => claudes.retry(id),
  'claude:save': (form) => claudes.save(form),
  'claude:cancelSave': () => claudes.cancelSave(),
  'claude:suggest': (email) => claudes.suggest(email),
  'claude:probe': (host) => claudes.probe(host),
})) {
  ipcMain.handle(channel, (event, argument) => (mainWindow && event.sender === mainWindow.webContents ? answer(argument) : null));
}

// ---------------------------------------------------------------- lifecycle

app.whenReady().then(() => {
  // Running from source shows a generic Electron icon in the Dock unless the
  // image is set explicitly. A packaged build takes it from the bundle instead.
  if (process.platform === 'darwin' && app.dock) {
    app.dock.setIcon(nativeImage.createFromPath(path.join(ASSETS, 'icon.png')));
  }

  // A saved choice wins over the system language, which is what makes the
  // selector in the window behave like a setting rather than a session toggle.
  locale = i18n.detect({ saved: settings.get('locale'), system: app.getLocale() });
  buildMenu();
  images.handleProtocols();
  appReady = true;
  // Opening a photo from Finder starts with the viewer alone; the main window
  // appears only when nothing was asked of the app.
  if (openQueue.length > 0) openQueue.splice(0).forEach(routeOpen);
  else createWindow();
  createTray();
  claudes.start();
  claudeWatch.set(true);
  watchFolderSources();
  watchClipboardFolder();
  syncClipboard();

  // A run started from the command line or a quick action writes to the same
  // journal directory. Watching it is what lets someone see an agent working
  // while the app is open.
  // Checked once a day at most, and never blocking startup. A machine with no
  // network simply carries on.
  updates.check(VERSION).then((found) => {
    if (!found) return;
    updateAvailable = found;
    send('update:available', found);
  });

  watcher.watchRuns(
    (update) => {
      send('run:external', update);
    },
    (runId) => localRuns.has(runId)
  );

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

// The tray is the primary surface, so closing the window leaves the app running
// rather than quitting it.
app.on('window-all-closed', () => {});
