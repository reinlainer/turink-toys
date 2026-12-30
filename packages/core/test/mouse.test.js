'use strict';

const test = require('node:test');
const assert = require('node:assert');

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const mouse = require('../src/tasks/mouse/helper');

const { parseLaunchctl, describe } = mouse;

// Only the pure parts are tested here. Turning a tool on or off would register
// or remove the person's real launch agent, which a test run must never touch.

function home(plists) {
  const paths = mouse.layout(fs.mkdtempSync(path.join(os.tmpdir(), 'turink-mouse-')));
  fs.mkdirSync(path.dirname(paths.plist), { recursive: true });
  if (plists.tools) fs.writeFileSync(paths.plist, mouse.plistXml(paths, plists.tools));
  if (plists.former) fs.writeFileSync(paths.former.plist, '<plist/>');
  return paths;
}

const on = ({ reverse, capture }) => ({ reverse, capture });

test('the helper and its files live under the given home directory', () => {
  const paths = mouse.layout('/Users/someone');
  assert.equal(paths.installedApp, '/Users/someone/Library/Application Support/turink-toys/helpers.noindex/Turink-Toys Mouse.app');
  assert.equal(paths.installed, `${paths.installedApp}/Contents/MacOS/mouse-tools`);
  assert.equal(paths.state, '/Users/someone/Library/Application Support/turink-toys/state/mouse-tools.json');
  assert.equal(paths.plist, `/Users/someone/Library/LaunchAgents/${mouse.LABEL}.plist`);
  assert.ok(paths.bundled.endsWith('/packages/core/native/build.noindex/Turink-Toys Mouse.app/Contents/MacOS/mouse-tools'));
});

test('the agent runs the installed helper with the tools that are on, reports its state and stays alive', () => {
  const xml = mouse.plistXml(mouse.layout('/Users/a&b'), { reverse: true, capture: false });
  assert.ok(xml.includes(`<string>${mouse.LABEL}</string>`));
  // A raw ampersand would make the property list unreadable to launchd.
  assert.ok(xml.includes('/Users/a&amp;b/Library/Application Support/turink-toys/helpers.noindex/Turink-Toys Mouse.app/Contents/MacOS/mouse-tools'));
  assert.ok(!/a&b/.test(xml));
  assert.ok(xml.includes('<string>--reverse</string>'));
  assert.ok(!xml.includes('--capture'));
  assert.match(xml, /<string>--state<\/string>\s*<string>[^<]*mouse-tools\.json<\/string>/);
  assert.match(xml, /<key>RunAtLoad<\/key>\s*<true\/>/);
  assert.match(xml, /<key>KeepAlive<\/key>\s*<true\/>/);
});

test('which tools are on is read back from the registered agent', () => {
  assert.deepEqual(on(mouse.registered(home({}))), { reverse: false, capture: false });
  for (const tools of [{ reverse: true, capture: true }, { reverse: true, capture: false }, { reverse: false, capture: true }]) {
    const found = mouse.registered(home({ tools }));
    assert.deepEqual(on(found), tools);
    assert.equal(found.agent.label, mouse.LABEL);
  }
});

test('a wheel still reversed by the former helper counts as reversed', () => {
  const found = mouse.registered(home({ former: true }));
  assert.deepEqual(on(found), { reverse: true, capture: false });
  assert.equal(found.agent.label, mouse.FORMER.label);
});

test('launchctl output yields the running pid, or none', () => {
  const running = 'gui/501/x = {\n\tstate = running\n\tpid = 4242\n\tendpoints = {\n\t}\n}';
  assert.deepEqual(parseLaunchctl(running), { loaded: true, pid: 4242 });
  assert.deepEqual(parseLaunchctl('gui/501/x = {\n\tstate = not running\n}'), { loaded: true, pid: null });
  assert.deepEqual(parseLaunchctl(''), { loaded: false, pid: null });
});

test('the helper state reads off, stopped, starting, needs-permission or active', () => {
  const agent = { pid: 10 };
  const cases = [
    [{ enabled: false, agent, state: { pid: 10, trusted: true, active: true } }, 'off'],
    [{ enabled: true, agent: { pid: null }, state: null }, 'stopped'],
    [{ enabled: true, agent, state: null }, 'starting'],
    // A report left by a previous process says nothing about the current one.
    [{ enabled: true, agent, state: { pid: 9, trusted: true, active: true } }, 'starting'],
    [{ enabled: true, agent, state: { pid: 10, trusted: false, active: false } }, 'needs-permission'],
    [{ enabled: true, agent, state: { pid: 10, trusted: true, active: false } }, 'starting'],
    [{ enabled: true, agent, state: { pid: 10, trusted: true, active: true } }, 'active'],
  ];
  for (const [input, expected] of cases) assert.equal(describe(input), expected, JSON.stringify(input));
});

test('the permission note appears only while permission is missing', () => {
  const { presentWheel } = require('../src/tasks/mouse/present');
  const t = (key, fallback) => fallback;
  assert.equal(presentWheel({ reversing: true, helper: 'needs-permission' }, t).notes.length, 1);
  assert.equal(presentWheel({ reversing: true, helper: 'active' }, t).notes.length, 0);
  assert.equal(presentWheel({ reversing: false, helper: 'off' }, t).rows[0].value, 'Follows System Settings');
});

test('the status shows the one helper once, with what holds it up', () => {
  const { presentStatus } = require('../src/tasks/mouse/present');
  const t = (key, fallback) => fallback;
  const show = (result) => presentStatus(result, t);
  const both = show({ reversing: true, helper: 'active', capture: { on: true, helper: 'shortcut-off' } });
  assert.deepEqual(both.rows.map((r) => r.value), ['Reversed', 'Copies a screenshot', 'Screenshot shortcut is off']);
  assert.equal(both.notes.length, 1);
  const wheel = show({ reversing: true, helper: 'needs-permission', capture: { on: false, helper: 'off' } });
  assert.deepEqual(wheel.rows.map((r) => r.value), ['Reversed', 'Plain click', 'Needs permission']);
  assert.equal(wheel.notes.length, 1);
});
