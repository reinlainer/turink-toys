#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

// Builds the app and puts it in /Applications in place of the previous copy.
// Without --release it is the development build, which has a name and identifier
// of its own and is for trying a change beside the installed release.
//
// The two share their settings and data, so only one of them runs: installing
// either quits the other. The development build goes once the trying is over,
// which is when a release is installed, or with --remove-dev on its own.
//
// Every copy of a bundle macOS has seen is offered in Spotlight, Launchpad and
// Open With, including one sitting in the build folder or in the Trash. So the
// old copy is deleted rather than trashed, the built one is removed once it has
// been copied, and Launch Services is told about each change instead of being
// left to find stale entries. Electron's own app in node_modules is withdrawn
// from Launch Services for the same reason.

const ROOT = path.resolve(__dirname, '..');
const bundle = (name, id) => ({ name, id, installed: path.join('/Applications', `${name}.app`) });
const RELEASE = bundle('Turink Toys', 'toys.turink.app');
const DEV = bundle('Turink Toys-dev', 'toys.turink.app.dev');
const ELECTRON = path.join(ROOT, 'node_modules', 'electron', 'dist', 'Electron.app');
const LSREGISTER =
  '/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework' +
  '/Support/lsregister';

const say = (line) => process.stdout.write(`${line}\n`);

function lsregister(args) {
  try {
    execFileSync(LSREGISTER, args, { stdio: 'ignore' });
  } catch {
    // An entry that is already gone is the normal case.
  }
}

function matches(pattern) {
  try {
    execFileSync('/usr/bin/pgrep', ['-f', pattern], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

// The app itself is started without arguments. The same program also serves
// agents with some, and those belong to their sessions and are left alone.
const appProcess = (app) => `^${app.installed}/Contents/MacOS/${app.name}$`;

function sleep(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

// Asked to quit first so it can stop its helpers; forced only if it will not.
function quit(app) {
  const running = () => matches(appProcess(app));
  if (!running()) return;
  try {
    execFileSync('/usr/bin/osascript', ['-e', `tell application id "${app.id}" to quit`], { stdio: 'ignore' });
  } catch {
    // Not answering Apple Events; handled below.
  }
  for (let i = 0; i < 20 && running(); i += 1) sleep(500);
  if (running()) {
    execFileSync('/usr/bin/pkill', ['-f', appProcess(app)], { stdio: 'ignore' });
    sleep(1000);
  }
  say(`Quit ${app.name}`);
}

function open(app) {
  execFileSync('/usr/bin/open', [app.installed]);
  say(`Opened ${app.name}`);
}

// An agent session keeps the copy it was started with and reads more of it
// later, so the copy stays for as long as one does.
function removeDev() {
  if (!fs.existsSync(DEV.installed)) return;
  quit(DEV);
  if (matches(`${DEV.installed}/Contents/`)) {
    say(`Kept ${DEV.installed}: agent sessions still use it. Run npm run uninstall:dev once they have ended.`);
    return;
  }
  lsregister(['-u', DEV.installed]);
  fs.rmSync(DEV.installed, { recursive: true, force: true });
  say(`Removed ${DEV.installed}`);
}

function install(app) {
  const built = path.join(ROOT, 'build.noindex', `${app.name}.app`);
  execFileSync(process.execPath, [path.join(__dirname, 'clean.js')], { stdio: 'inherit' });
  execFileSync(process.execPath, [path.join(__dirname, 'bundle-app.js'), ...(app === RELEASE ? ['--release'] : [])], { stdio: 'inherit' });

  quit(RELEASE);
  quit(DEV);
  fs.rmSync(app.installed, { recursive: true, force: true });
  execFileSync('/usr/bin/ditto', [built, app.installed]);
  say(`Installed ${app.installed}`);

  lsregister(['-u', built]);
  fs.rmSync(path.dirname(built), { recursive: true, force: true });
  lsregister(['-u', ELECTRON]);
  lsregister(['-f', app.installed]);
}

function main() {
  if (process.platform !== 'darwin') {
    say('The app is installed on macOS only.');
    return;
  }
  const only = process.argv.includes('--remove-dev');
  const app = only || process.argv.includes('--release') ? RELEASE : DEV;
  if (!only) install(app);
  if (app === RELEASE) removeDev();
  if (fs.existsSync(app.installed) && !matches(appProcess(app))) open(app);
}

main();
