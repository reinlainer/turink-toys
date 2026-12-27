'use strict';

const { BrowserWindow, screen } = require('electron');
const { compareWindow, pickLayout } = require('./renderer/viewer-math');

// The viewer is one window, reused for every photo, so opening another photo
// from Finder never leaves a trail of windows behind.
//
// Its size follows the "뷰어 창" setting. The page reports each photo's size
// once it has decoded it, and the size is worked out here because only the main
// process knows which screen the window is on.
//
//   first     fits the photo whenever the viewer is opened, then keeps its size
//             while the person pages through the folder
//   each      fits every photo as it is shown, keeping the window's centre
//   remember  opens at the size the person last gave it, whatever the photo
//
// While photos are compared, "first" and "each" fit the window to their
// arrangement and "remember" leaves it alone.

const MIN = { width: 420, height: 300 };
const SHARE = 0.8;
const BACKGROUND = '#0f1113';
// The window buttons sit centred on the page's 44 pt top bar.
const BUTTONS = { x: 16, y: 15 };

function createViewer({ preload, page, settings, onClosed }) {
  let win = null;
  let loaded = false;
  let queued = null;
  let fitNext = false;
  let current = null;
  let natural = null;
  // The size the window was last given here, to tell it from one the person
  // gives it.
  let asked = null;
  // While comparing: { fresh, before }. fresh is a comparison the viewer was
  // opened with; before is where the window was when one began from a photo.
  let comparing = null;
  // A comparison left in full screen puts the window right once it is back.
  let afterFullScreen = null;

  const mode = () => settings.get('images.view', {}).windowSize || 'first';

  function make() {
    const remembered = settings.get('images.viewerSize', null);
    win = new BrowserWindow({
      width: remembered ? remembered.width : 960,
      height: remembered ? remembered.height : 640,
      minWidth: MIN.width,
      minHeight: MIN.height,
      show: false,
      titleBarStyle: 'hidden',
      trafficLightPosition: BUTTONS,
      backgroundColor: BACKGROUND,
      webPreferences: { preload, contextIsolation: true, nodeIntegration: false },
    });
    // The window buttons sit over the photo, so they only appear with the rest
    // of the top edge.
    win.setWindowButtonVisibility(false);
    loaded = false;
    win.webContents.on('did-finish-load', () => {
      loaded = true;
      if (queued) win.webContents.send('viewer:load', queued);
      queued = null;
    });
    // macOS reports every change of size here, the ones made below included,
    // and only the person's own are worth remembering.
    win.on('resized', () => {
      if (win.isSimpleFullScreen()) return;
      const [width, height] = win.getSize();
      if (asked && Math.abs(asked.width - width) <= 1 && Math.abs(asked.height - height) <= 1) return;
      asked = null;
      const [contentWidth, contentHeight] = win.getContentSize();
      settings.set('images.viewerSize', { width: contentWidth, height: contentHeight });
    });
    win.on('closed', () => {
      win = null;
      asked = null;
      onClosed(current);
    });
    win.loadFile(page);
  }

  // compare is { files, stand } when photos are to be compared. The grid then
  // keeps the focus it has when the window closes on them.
  function open(file, list, compare) {
    current = compare ? null : file;
    fitNext = true;
    comparing = null;
    afterFullScreen = null;
    const payload = { file, list, compare };
    if (!win) make();
    if (loaded) win.webContents.send('viewer:load', payload);
    else queued = payload;
    if (win.isVisible()) win.focus();
  }

  function areaNear(point) {
    return screen.getDisplayNearestPoint(point).workArea;
  }

  function fitted(natural, area) {
    const k = Math.min((area.width * SHARE) / natural.width, (area.height * SHARE) / natural.height, 1);
    return {
      width: Math.max(MIN.width, Math.round(natural.width * k)),
      height: Math.max(MIN.height, Math.round(natural.height * k)),
    };
  }

  function clampInto(bounds, area) {
    return {
      ...bounds,
      x: Math.round(Math.max(area.x, Math.min(area.x + area.width - bounds.width, bounds.x))),
      y: Math.round(Math.max(area.y, Math.min(area.y + area.height - bounds.height, bounds.y))),
    };
  }

  function place(bounds, animate) {
    asked = { width: bounds.width, height: bounds.height };
    win.setBounds(bounds, animate);
  }

  // Resizes around the window's own centre rather than jumping back to the
  // middle of the screen.
  function resizeTo(size) {
    const old = win.getBounds();
    const area = areaNear({ x: old.x + old.width / 2, y: old.y + old.height / 2 });
    place(clampInto({ ...size, x: old.x + (old.width - size.width) / 2, y: old.y + (old.height - size.height) / 2 }, area), true);
  }

  // A first appearance is centred on the screen the pointer is on.
  function appear(sizeIn) {
    const area = areaNear(screen.getCursorScreenPoint());
    const remembered = settings.get('images.viewerSize', null);
    const size = mode() === 'remember' && remembered ? remembered : sizeIn(area);
    win.setContentSize(size.width, size.height);
    const [width, height] = win.getSize();
    place(clampInto({ width, height, x: area.x + (area.width - width) / 2, y: area.y + (area.height - height) / 2 }, area));
    win.show();
  }

  function areaHere() {
    const at = win.getBounds();
    return areaNear({ x: at.x + at.width / 2, y: at.y + at.height / 2 });
  }

  // Called when the page has the photo's own size.
  function shown(file, size) {
    if (!win) return;
    current = file;
    natural = size;
    if (win.isSimpleFullScreen()) {
      fitNext = false;
      return;
    }
    const how = mode();
    if (!win.isVisible()) appear((area) => fitted(natural, area));
    else if ((fitNext && how === 'first') || how === 'each') resizeTo(fitted(natural, areaHere()));
    fitNext = false;
  }

  // Reading large photos can take a while, and a window that has not appeared
  // yet has nowhere to say so.
  function waiting() {
    if (win && !win.isVisible()) appear(() => ({ width: 960, height: 640 }));
  }

  // Called when the page has the size of every photo to compare, null for one
  // it could not read. Answers with the arrangement and the size the page is
  // about to have. The answer goes out before the window moves, because an
  // animated resize holds this process until it is done.
  function compare(photos, fresh) {
    if (!win) return null;
    if (!comparing) comparing = { fresh, before: null };
    fitNext = false;
    const here = () => {
      const [width, height] = win.getContentSize();
      return { layout: pickLayout(photos, { width, height }), width, height };
    };
    if (win.isSimpleFullScreen()) return here();
    const suited = (area) => {
      const best = compareWindow(photos, { width: area.width * SHARE, height: area.height * SHARE });
      return { ...best, width: Math.max(MIN.width, best.width), height: Math.max(MIN.height, best.height) };
    };
    if (!win.isVisible()) {
      appear(suited);
      return here();
    }
    if (mode() === 'remember') return here();
    if (!comparing.fresh && !comparing.before) comparing.before = win.getBounds();
    const best = suited(areaHere());
    setTimeout(() => win && comparing && resizeTo({ width: best.width, height: best.height }), 0);
    return best;
  }

  // Back to one photo, whose size is null for a video or a PDF.
  function compareEnd(file, size) {
    if (!win || !comparing) return;
    const { fresh, before } = comparing;
    comparing = null;
    current = file;
    natural = size;
    if (mode() === 'remember' || (!fresh && !before)) return;
    const settle = () => {
      if (natural && (fresh || mode() === 'each')) resizeTo(fitted(natural, areaHere()));
      else if (before) place(clampInto(before, areaHere()), true);
    };
    if (win.isSimpleFullScreen()) afterFullScreen = settle;
    else setTimeout(() => win && !comparing && settle(), 0);
  }

  // macOS puts the buttons back in their default place when they are shown
  // again, so the position is set every time they appear.
  function showButtons(visible) {
    if (!win || win.isSimpleFullScreen()) return;
    win.setWindowButtonVisibility(Boolean(visible));
    if (visible) win.setWindowButtonPosition(BUTTONS);
  }

  // Simple full screen covers the current screen in place instead of moving
  // the window to a desktop of its own, which viewers are criticised for.
  function toggleFullScreen() {
    if (!win) return false;
    const next = !win.isSimpleFullScreen();
    win.setSimpleFullScreen(next);
    win.setWindowButtonVisibility(false);
    if (!next && afterFullScreen) {
      if (!comparing) afterFullScreen();
      afterFullScreen = null;
    }
    return next;
  }

  function close() {
    if (win) win.close();
  }

  return {
    open,
    shown,
    waiting,
    compare,
    compareEnd,
    showButtons,
    toggleFullScreen,
    close,
    owns: (contents) => Boolean(win) && contents === win.webContents,
  };
}

module.exports = { createViewer };
