'use strict';

const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');
const { promisify } = require('util');
const { dirs } = require('../../kernel/paths');
const { fail } = require('../../kernel/errors');
const { plist } = require('../../kernel/plist');

const run = promisify(execFile);

// The mouse tools share one native helper, run as a per-user launch agent. Which
// of them are on is nothing more than what the registered agent is told to do,
// so there is no setting to drift out of step with what is actually running.
//
// The helper is a small background application copied out of the bundle with the
// signature it was built with. macOS remembers the permission it was given by
// the certificate in that signature. A build signed ad hoc has none and counts as
// new each time, so the copy is replaced only when the helper's own version
// changes; updating Turink Toys alone keeps the permission even then.

const HELPER = require('../../../native/helpers').helper('mouse-tools');
const LABEL = HELPER.identifier;
const TOOLS = ['reverse', 'capture'];

// The helper that only reversed the wheel, up to 0.3.0. It keeps working until
// a tool is next turned on or off, and is then taken over: running beside the
// new one it would reverse the wheel a second time.
const FORMER = { label: 'toys.turink.app.scroll-reverser', name: 'Turink-Toys Scroll Reverser', executable: 'scroll-reverser' };

// launchctl print has no machine-readable form; the pid line is the one field
// relied on, and its absence means the agent is loaded but not running.
function parseLaunchctl(text) {
  const match = /^\s*pid = (\d+)\s*$/m.exec(text || '');
  return { loaded: Boolean(text), pid: match ? Number(match[1]) : null };
}

// off: not registered. stopped: registered but not running. starting: running
// but has not reported yet. needs-permission: waiting for the permission in System Settings.
// active: working.
function describe({ enabled, agent, state }) {
  if (!enabled) return 'off';
  if (!agent || !agent.pid) return 'stopped';
  if (!state || state.pid !== agent.pid) return 'starting';
  if (!state.trusted) return 'needs-permission';
  return state.active ? 'active' : 'starting';
}

function domain() {
  return `gui/${process.getuid()}`;
}

function readState(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

async function helperVersion(binary) {
  try {
    const { stdout } = await run(binary, ['--version']);
    return stdout.trim();
  } catch {
    return null;
  }
}

// The name and identifier live in Info.plist rather than in the executable, so
// a change to either replaces the copy even when VERSION stays the same.
function sameInfo(paths) {
  const info = (app) => {
    try {
      return fs.readFileSync(path.join(app, 'Contents', 'Info.plist'), 'utf8');
    } catch {
      return null;
    }
  };
  const bundled = info(paths.bundledApp);
  return bundled !== null && bundled === info(paths.installedApp);
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function layout(home = dirs.home) {
  const support = path.join(home, 'Library', 'Application Support', 'turink-toys');
  const agents = path.join(home, 'Library', 'LaunchAgents');
  // The copy stays out of Spotlight for the same reason as the bundled one; see
  // native/helpers.js.
  const installedApp = path.join(support, 'helpers.noindex', `${HELPER.name}.app`);
  return {
    bundledApp: HELPER.app,
    bundled: HELPER.binary,
    installedApp,
    installed: path.join(installedApp, 'Contents', 'MacOS', HELPER.executable),
    state: path.join(support, 'state', `${HELPER.executable}.json`),
    plist: path.join(agents, `${LABEL}.plist`),
    former: {
      installedApp: path.join(support, 'helpers.noindex', `${FORMER.name}.app`),
      state: path.join(support, 'state', `${FORMER.executable}.json`),
      plist: path.join(agents, `${FORMER.label}.plist`),
    },
  };
}

// KeepAlive brings the helper back if it ever exits; without it a crash would
// silently turn the tools off.
function plistXml(paths, tools) {
  return plist({
    Label: LABEL,
    ProgramArguments: [paths.installed, ...TOOLS.filter((tool) => tools[tool]).map((tool) => `--${tool}`), '--state', paths.state],
    RunAtLoad: true,
    KeepAlive: true,
    ProcessType: 'Interactive',
  });
}

function readPlist(file) {
  try {
    return fs.readFileSync(file, 'utf8');
  } catch (err) {
    if (err.code === 'ENOENT') return null;
    throw err;
  }
}

// Which tools are on, and the agent that is doing the work: the current one if
// it is registered, else the former one.
function registered(paths) {
  const xml = readPlist(paths.plist);
  const former = readPlist(paths.former.plist) !== null;
  return {
    reverse: former || (xml !== null && xml.includes('<string>--reverse</string>')),
    capture: xml !== null && xml.includes('<string>--capture</string>'),
    agent: xml !== null || !former ? { label: LABEL, state: paths.state } : { label: FORMER.label, state: paths.former.state },
  };
}

async function agentInfo(label) {
  try {
    const { stdout } = await run('/bin/launchctl', ['print', `${domain()}/${label}`]);
    return parseLaunchctl(stdout);
  } catch {
    return parseLaunchctl('');
  }
}

async function status(paths = layout()) {
  const { reverse, capture, agent } = registered(paths);
  const info = reverse || capture ? await agentInfo(agent.label) : null;
  const state = info ? readState(agent.state) : null;
  const helper = (enabled) => describe({ enabled, agent: info, state });
  const capturing = helper(capture);
  return {
    pid: info && info.pid,
    reverse: { on: reverse, helper: helper(reverse) },
    // The screenshot is started with a macOS shortcut, which can be turned off.
    capture: { on: capture, helper: capturing === 'active' && state.shortcut === false ? 'shortcut-off' : capturing },
  };
}

async function install(paths) {
  const bundled = await helperVersion(paths.bundled);
  if (!bundled) {
    fail('HELPER_MISSING', `${HELPER.name} is not part of this build.`, {
      hint: 'In a source checkout, run "npm run helpers" and try again. A release build always includes it.',
    });
  }
  if ((await helperVersion(paths.installed)) === bundled && sameInfo(paths)) return { replaced: false, version: bundled };

  const existed = fs.existsSync(paths.installedApp);
  const temp = path.join(path.dirname(paths.installedApp), `.${path.basename(paths.installedApp)}.new`);
  fs.rmSync(temp, { recursive: true, force: true });
  fs.mkdirSync(path.dirname(temp), { recursive: true });
  fs.cpSync(paths.bundledApp, temp, { recursive: true, verbatimSymlinks: true });
  fs.rmSync(paths.installedApp, { recursive: true, force: true });
  fs.renameSync(temp, paths.installedApp);
  return { replaced: existed, version: bundled };
}

async function bootout(label) {
  try {
    await run('/bin/launchctl', ['bootout', `${domain()}/${label}`]);
  } catch {
    // Not loaded is the usual reason, and the goal is the same either way.
  }
}

async function removeFormer(paths) {
  await bootout(FORMER.label);
  fs.rmSync(paths.former.plist, { force: true });
  fs.rmSync(paths.former.state, { force: true });
  fs.rmSync(paths.former.installedApp, { recursive: true, force: true });
}

async function stop(paths) {
  await bootout(LABEL);
  fs.rmSync(paths.plist, { force: true });
  fs.rmSync(paths.state, { force: true });
  await removeFormer(paths);
  // The installed helper stays, so turning a tool back on later finds the
  // permission already granted.
}

async function start(paths, tools) {
  const formerlyOn = readPlist(paths.former.plist) !== null;
  // Before anything is stopped, so a build without the helper changes nothing.
  const installed = await install(paths);
  await removeFormer(paths);

  // An agent already running the same helper with the same tools is left alone,
  // so turning a tool on twice does not restart it. A replaced helper always
  // restarts, since the running process is still the old copy.
  const xml = plistXml(paths, tools);
  if (installed.replaced || readPlist(paths.plist) !== xml || !(await agentInfo(LABEL)).pid) {
    fs.mkdirSync(path.dirname(paths.plist), { recursive: true });
    fs.mkdirSync(path.dirname(paths.state), { recursive: true });
    fs.writeFileSync(paths.plist, xml);
    fs.rmSync(paths.state, { force: true });
    await bootout(LABEL);
    await run('/bin/launchctl', ['bootstrap', domain(), paths.plist]);
  }
  return installed.replaced || formerlyOn;
}

// The application macOS has to be given the permission for.
function permissionApp(paths = layout()) {
  return registered(paths).agent.label === FORMER.label ? paths.former.installedApp : paths.installedApp;
}

// Turns one tool on or off and leaves the other as it is.
async function set(tool, on, paths = layout()) {
  const { reverse, capture } = registered(paths);
  const before = { reverse, capture };
  if (!on && !before[tool]) {
    const now = await status(paths);
    return { ...now[tool], pid: now.pid, changed: false, replaced: false };
  }
  const tools = { ...before, [tool]: on };
  let replaced = false;
  if (tools.reverse || tools.capture) replaced = await start(paths, tools);
  else await stop(paths);

  // The helper reports within moments of starting; waiting briefly lets the
  // result say whether permission is still needed.
  let now = await status(paths);
  for (let i = 0; i < 15 && [now.reverse, now.capture].some((t) => t.helper === 'starting'); i++) {
    await sleep(200);
    now = await status(paths);
  }
  return { ...now[tool], pid: now.pid, changed: before[tool] !== on, replaced };
}

module.exports = { LABEL, HELPER, FORMER, layout, plistXml, parseLaunchctl, describe, registered, permissionApp, status, set };
