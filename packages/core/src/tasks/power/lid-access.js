'use strict';

const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');
const { promisify } = require('util');
const { defineTask } = require('../../kernel/manifest');
const { register } = require('../../kernel/registry');
const { fail } = require('../../kernel/errors');
const { requireRoot, isRoot } = require('../../kernel/privilege');
const { row } = require('../../kernel/present');
const pmset = require('./pmset');

const exec = promisify(execFile);

// Switching lid sleep needs root, and the macOS administrator prompt asks for
// the password every time. Granting access installs, once, a sudoers rule that
// lets one user run exactly two commands without a password:
//
//   /usr/bin/pmset -a disablesleep 0
//   /usr/bin/pmset -a disablesleep 1
//
// Nothing the user owns is ever named in the rule. The app bundle and this
// command line live in user-writable places, so letting them run as root would
// let any program that rewrites them become root.
//
// The timed restore cannot be a daemon installed per switch any more, since
// that needs root each time. A root-owned daemon installed with the rule wakes
// every minute and at boot, reads the restore time from a file the user can
// write, and turns sleep back on once that time has passed. Whoever can write
// the file can only move the restore earlier or later, which the rule already
// allows them to do directly.

const VISUDO = '/usr/sbin/visudo';
const LAUNCHCTL = '/bin/launchctl';
const SUDOERS_DIR = '/etc/sudoers.d';
const DAEMON_DIR = '/Library/LaunchDaemons';
const SUPPORT_DIR = '/Library/Application Support/turink-toys';

const ALLOWED = [`${pmset.PMSET} -a disablesleep 0`, `${pmset.PMSET} -a disablesleep 1`];

// sudo skips files in sudoers.d whose name contains a dot, so the staging copy
// checked by visudo is never read as a rule while it is being written.
function locations(uid) {
  const dir = path.join(SUPPORT_DIR, `lid-${uid}`);
  const label = `com.turink.toys.lid-watch-${uid}`;
  return {
    rule: path.join(SUDOERS_DIR, `turink-toys-lid-${uid}`),
    ruleStaging: path.join(SUDOERS_DIR, `.turink-toys-lid-${uid}`),
    label,
    plist: path.join(DAEMON_DIR, `${label}.plist`),
    dir,
    restoreFile: path.join(dir, 'restore-at'),
  };
}

// The user whose access is meant. Under sudo the process is root and SUDO_UID
// names the person who asked; under the app's administrator prompt there is no
// such variable and the caller passes the id instead.
function currentUid() {
  if (!isRoot()) return process.getuid();
  const uid = Number(process.env.SUDO_UID);
  return Number.isInteger(uid) && uid > 0 ? uid : null;
}

const xml = (value) => String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function sudoersRule(user) {
  // ALL is a sudoers keyword that would grant the commands to every user.
  if (!/^[A-Za-z0-9_][A-Za-z0-9_.-]*$/.test(user) || user === 'ALL') {
    throw new Error(`Refusing to write a sudoers rule for the user name "${user}".`);
  }
  return [
    '# Turink Toys: lets this one user turn lid sleep off and on without a password.',
    '# It allows these two commands with exactly these arguments and nothing else.',
    `${user} ALL = (root) NOPASSWD: ${ALLOWED.join(', ')}`,
    '',
  ].join('\n');
}

// The file is read as data only: at most sixteen bytes, digits kept, so its
// contents can never become part of a command. A symbolic link or anything that
// is not a plain file is ignored. An unreadable time counts as already passed,
// because restoring sleep is the safe direction.
function watchScript(pmsetPath = pmset.PMSET) {
  return [
    'f="$RESTORE_FILE"',
    '[ -f "$f" ] && [ ! -L "$f" ] || exit 0',
    'at=$(/usr/bin/head -c 16 "$f" | /usr/bin/tr -cd 0-9)',
    '[ "$(/bin/date +%s)" -ge "${at:-0}" ] || exit 0',
    `${pmsetPath} -a disablesleep 0 && /bin/rm -f "$f"`,
  ].join('\n');
}

// StartInterval wakes the job once a minute and runs a missed interval after
// the Mac wakes; RunAtLoad covers a reboot past the restore time. The script is
// inside this root-owned file, so there is no separate script to tamper with.
function watchPlist(uid) {
  const where = locations(uid);
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>${xml(where.label)}</string>
  <key>ProgramArguments</key>
  <array>
    <string>/bin/sh</string>
    <string>-c</string>
    <string>${xml(watchScript())}</string>
  </array>
  <key>EnvironmentVariables</key>
  <dict>
    <key>RESTORE_FILE</key>
    <string>${xml(where.restoreFile)}</string>
  </dict>
  <key>StartInterval</key>
  <integer>60</integer>
  <key>RunAtLoad</key>
  <true/>
</dict>
</plist>
`;
}

function lstat(target) {
  try {
    return fs.lstatSync(target);
  } catch {
    return null;
  }
}

// sudo ignores a rule file that is not owned by root or that others can write,
// and launchd refuses such a daemon, so a piece only counts in that state.
const rootOwned = (stat) => Boolean(stat && stat.isFile() && stat.uid === 0 && (stat.mode & 0o022) === 0);

// Read from the files alone, without asking sudo, because the power screen
// polls it and every sudo call is written to the system log. A rule that is in
// place but still refused shows up when switching, which then falls back to the
// administrator prompt.
function state(uid = currentUid()) {
  if (!uid) return 'none';
  const where = locations(uid);
  const rule = lstat(where.rule);
  const plist = lstat(where.plist);
  const dir = lstat(where.dir);
  if (!rule && !plist && !dir) return 'none';
  const dirOk = Boolean(dir && dir.isDirectory() && dir.uid === uid);
  return rootOwned(rule) && rootOwned(plist) && dirOk ? 'granted' : 'broken';
}

// Epoch seconds, written beside and then renamed over the old file so the
// daemon never reads half a number.
function writeRestore(restoreAt, uid = currentUid()) {
  const where = locations(uid);
  const staging = `${where.restoreFile}.${process.pid}`;
  fs.writeFileSync(staging, String(Math.floor(new Date(restoreAt).getTime() / 1000)), { mode: 0o644 });
  fs.renameSync(staging, where.restoreFile);
}

// Root reads this file too, so it is opened without following a link and only
// a plain file is read, the same limits the daemon applies.
function readRestore(uid = currentUid()) {
  if (!uid) return null;
  let fd;
  try {
    const { O_RDONLY, O_NOFOLLOW, O_NONBLOCK } = fs.constants;
    fd = fs.openSync(locations(uid).restoreFile, O_RDONLY | O_NOFOLLOW | O_NONBLOCK);
    if (!fs.fstatSync(fd).isFile()) return null;
    const buffer = Buffer.alloc(16);
    const digits = buffer.toString('utf8', 0, fs.readSync(fd, buffer, 0, 16, 0)).replace(/\D/g, '');
    return digits ? new Date(Number(digits) * 1000).toISOString() : null;
  } catch {
    return null;
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
  }
}

function clearRestore(uid = currentUid()) {
  if (uid) fs.rmSync(locations(uid).restoreFile, { force: true });
}

// Run as root by the administrator prompt or sudo: nothing pending for any user
// may outlive a change made that way, so every user's file is cleared. unlink
// removes a symbolic link itself, never what it points to.
function clearAllRestores() {
  let entries = [];
  try {
    entries = fs.readdirSync(SUPPORT_DIR).filter((name) => /^lid-\d+$/.test(name));
  } catch {
    return;
  }
  for (const name of entries) unlinkQuietly(path.join(SUPPORT_DIR, name, 'restore-at'));
}

function unlinkQuietly(target) {
  try {
    fs.unlinkSync(target);
  } catch {
    // Already gone, or a folder someone put there, which root leaves alone.
  }
}

// The folder belongs to the user, so root removes only the entries in it, one
// unlink each, and never walks into a subfolder that could be swapped for a
// link while it works. Anything it cannot unlink stays, with the folder.
function removeUserFolder(dir) {
  let names = [];
  try {
    names = fs.readdirSync(dir);
  } catch {
    return;
  }
  for (const name of names) unlinkQuietly(path.join(dir, name));
  try {
    fs.rmdirSync(dir);
  } catch {
    // Not empty; left in place.
  }
}

// Either mechanism may hold a restore: the one-off daemon the administrator
// prompt installs, or the file the watch daemon reads. Sleep returns at
// whichever comes first. The ISO strings share one format, so they sort as
// times.
function pendingRestore(uid = currentUid()) {
  return [pmset.scheduledRestore(), readRestore(uid)].filter(Boolean).sort()[0] || null;
}

async function userName(uid) {
  const { stdout } = await exec('/usr/bin/id', ['-nu', String(uid)]);
  return stdout.trim();
}

async function groupId(uid) {
  const { stdout } = await exec('/usr/bin/id', ['-g', String(uid)]);
  return Number(stdout.trim());
}

function writeRootFile(target, content, mode) {
  const staging = `${path.dirname(target)}/.${path.basename(target)}.${process.pid}`;
  fs.rmSync(staging, { force: true });
  fs.writeFileSync(staging, content, { mode, flag: 'wx' });
  fs.chmodSync(staging, mode);
  fs.renameSync(staging, target);
}

async function unloadWatch(where) {
  await exec(LAUNCHCTL, ['bootout', `system/${where.label}`]).catch(() => {});
  fs.rmSync(where.plist, { force: true });
}

// The daemon is put in place before the rule, so there is never a moment when
// sleep can be switched off without a password and nothing would restore it.
async function grant(uid) {
  const where = locations(uid);
  const user = await userName(uid);
  const gid = await groupId(uid);

  fs.mkdirSync(SUPPORT_DIR, { recursive: true, mode: 0o755 });
  const existing = lstat(where.dir);
  if (existing && (existing.isSymbolicLink() || !existing.isDirectory())) fs.rmSync(where.dir, { force: true });
  fs.mkdirSync(where.dir, { recursive: true, mode: 0o755 });
  fs.chownSync(where.dir, uid, gid);

  await exec(LAUNCHCTL, ['bootout', `system/${where.label}`]).catch(() => {});
  writeRootFile(where.plist, watchPlist(uid), 0o644);
  try {
    await exec(LAUNCHCTL, ['bootstrap', 'system', where.plist]);
  } catch (err) {
    fs.rmSync(where.plist, { force: true });
    throw err;
  }

  fs.rmSync(where.ruleStaging, { force: true });
  fs.writeFileSync(where.ruleStaging, sudoersRule(user), { mode: 0o440, flag: 'wx' });
  fs.chmodSync(where.ruleStaging, 0o440);
  try {
    await exec(VISUDO, ['-cf', where.ruleStaging]);
  } catch (err) {
    fs.rmSync(where.ruleStaging, { force: true });
    await unloadWatch(where);
    throw err;
  }
  fs.renameSync(where.ruleStaging, where.rule);
  return user;
}

// A restore still pending is handed to the one-off daemon the administrator
// prompt has always used, so taking the access away never leaves the Mac
// awake with the lid shut and nothing to switch it back.
async function revoke(uid) {
  const where = locations(uid);
  const pending = readRestore(uid);
  const settings = await pmset.readSettings();
  if (settings.lidSleepDisabled && pending) {
    if (new Date(pending).getTime() <= Date.now()) await pmset.setLidSleepDisabled(false);
    else await pmset.scheduleRestore(pending);
  }
  fs.rmSync(where.rule, { force: true });
  fs.rmSync(where.ruleStaging, { force: true });
  await unloadWatch(where);
  removeUserFolder(where.dir);
}

register(
  defineTask({
    id: 'power.lid-access',
    title: 'Lid setting without a password',
    summary: 'Allow or stop switching lid sleep without the administrator password',
    whenToUse:
      'Setting up once so that power.lid no longer asks for the administrator password, or taking that away again. Granting lets this one user run "pmset -a disablesleep 0" and "pmset -a disablesleep 1" as root without a password, and nothing else. Requires administrator rights itself, so an agent cannot complete it alone.',
    risk: 'mutate',
    cost: 'instant',
    idempotent: true,
    errors: ['NEEDS_PRIVILEGE', 'INVALID_INPUT', 'FAILED'],
    input: {
      type: 'object',
      properties: {
        action: {
          label: 'Action',
          type: 'string',
          enum: ['grant', 'revoke'],
          default: 'grant',
          description: 'grant allows switching without a password; revoke takes it away.',
        },
        owner: {
          label: 'User',
          type: 'integer',
          minimum: 1,
          description: 'User id the access is for. Defaults to the user who ran sudo.',
        },
      },
    },
    output: {
      type: 'object',
      properties: {
        access: { type: 'string', description: 'granted, none, or broken when only part of it is in place.' },
        allows: { type: 'array', description: 'The commands that run without a password.' },
      },
    },
    examples: [
      { description: 'Stop asking for the password', command: 'sudo turink-toys power.lid-access --action grant' },
      { description: 'Ask for the password again', command: 'sudo turink-toys power.lid-access --action revoke' },
    ],
    present(result, t) {
      const granted = result.access === 'granted';
      return {
        rows: [
          row(
            t('result.lidAccess', 'Lid setting without a password'),
            granted ? t('result.lidAccessGranted', 'Allowed') : t('result.lidAccessNone', 'Not allowed'),
            granted ? 'good' : null
          ),
        ],
        notes: granted ? [t('result.lidAccessScope', 'Only turning lid sleep off and on runs without a password.')] : [],
      };
    },

    async execute(run, input) {
      requireRoot('power', input.action === 'revoke' ? 'Removing the lid access' : 'Granting the lid access');
      const uid = input.owner || currentUid();
      if (!Number.isInteger(uid) || uid < 1) {
        fail('INVALID_INPUT', 'The user to grant the access to is unknown.', {
          hint: 'Run it with sudo from your own account, or pass --owner with your user id (id -u).',
        });
      }

      try {
        if (input.action === 'revoke') {
          await revoke(uid);
          run.info('The lid setting asks for the administrator password again.');
        } else {
          const user = await grant(uid);
          run.info(`${user} can now switch lid sleep without a password.`);
        }
      } catch (err) {
        fail('FAILED', String(err.stderr || err.message).trim(), {
          hint: 'Try again. "turink-toys power.status" shows whether the access is in place.',
        });
      }

      const access = state(uid);
      return { access, allows: access === 'granted' ? ALLOWED : [] };
    },
  })
);

module.exports = {
  ALLOWED,
  locations,
  currentUid,
  sudoersRule,
  watchScript,
  watchPlist,
  state,
  writeRestore,
  readRestore,
  clearRestore,
  clearAllRestores,
  pendingRestore,
};
