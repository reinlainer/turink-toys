'use strict';

const { row } = require('../../kernel/present');

// mouse.status shows together what mouse.reverse and mouse.capture each show on
// their own.

function helperText(helper, t) {
  switch (helper) {
    case 'active':
      return t('result.helperActive', 'Running');
    case 'needs-permission':
      return t('result.helperNeedsPermission', 'Needs permission');
    case 'starting':
      return t('result.helperStarting', 'Starting');
    case 'shortcut-off':
      return t('result.helperShortcutOff', 'Screenshot shortcut is off');
    case 'stopped':
      return t('result.helperStopped', 'Not running');
    default:
      return t('result.helperOff', 'Off');
  }
}

const TONE = { active: 'good', 'needs-permission': 'warn', 'shortcut-off': 'warn', stopped: 'warn' };

const wheelRow = (reversing, t) =>
  row(
    t('result.wheelDirection', 'Mouse wheel'),
    reversing ? t('result.wheelReversed', 'Reversed') : t('result.wheelSystem', 'Follows System Settings')
  );

const buttonRow = (capturing, t) =>
  row(
    t('result.wheelButton', 'Holding the wheel button'),
    capturing ? t('result.wheelCaptures', 'Copies a screenshot') : t('result.wheelClicks', 'Plain click')
  );

const helperRow = (helper, t) => row(t('result.mouseHelper', 'Mouse helper'), helperText(helper, t), TONE[helper] || null);

function notes(helper, t) {
  switch (helper) {
    case 'needs-permission':
      return [
        t(
          'result.mousePermissionNote',
          'Allow Turink-Toys Mouse in System Settings > Privacy & Security > System & App Protection Override (Accessibility in earlier versions of macOS). If it is not in the list, press + and add it. In macOS 27.3 or later, then choose Override System Protections. If it is already allowed, remove it from the list and add it again.'
        ),
      ];
    case 'shortcut-off':
      return [
        t(
          'result.captureShortcutNote',
          'Turn on "Copy picture of selected area to the clipboard" in System Settings > Keyboard > Keyboard Shortcuts > Screenshots.'
        ),
      ];
    case 'stopped':
      return [t('result.mouseStoppedNote', 'The helper is registered but not running. Turn this off and on again.')];
    default:
      return [];
  }
}

function presentWheel(result, t) {
  const { reversing = false, helper = 'off' } = result || {};
  return { rows: [wheelRow(reversing, t), helperRow(helper, t)], notes: notes(helper, t) };
}

function presentCapture(result, t) {
  const { capturing = false, helper = 'off' } = result || {};
  return { rows: [buttonRow(capturing, t), helperRow(helper, t)], notes: notes(helper, t) };
}

// One helper serves both tools, so its state is shown once. Capture is asked
// first because it alone can be held up by the shortcut.
function presentStatus(result, t) {
  const { reversing = false, helper = 'off', capture = { on: false, helper: 'off' } } = result || {};
  const shared = capture.on ? capture.helper : helper;
  return { rows: [wheelRow(reversing, t), buttonRow(capture.on, t), helperRow(shared, t)], notes: notes(shared, t) };
}

module.exports = { presentWheel, presentCapture, presentStatus };
