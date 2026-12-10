'use strict';

const { execFile } = require('child_process');
const { promisify } = require('util');
const { fail } = require('./errors');

const run = promisify(execFile);

// Raising privilege is confined to the power and tunnel domains and to this
// module. Any other caller reaching here is a defect, so the guard throws
// rather than prompting.
const ALLOWED_DOMAINS = new Set(['power', 'tunnel']);

function assertAllowed(domain) {
  if (!ALLOWED_DOMAINS.has(domain)) {
    throw new Error(`domain "${domain}" may not raise privilege`);
  }
}

function isRoot() {
  return typeof process.getuid === 'function' && process.getuid() === 0;
}

// An agent runs without a terminal that can host an authentication dialog, so
// it is told what to do instead of being left with an opaque failure.
function requireRoot(domain, action) {
  assertAllowed(domain);
  if (isRoot()) return;
  fail('NEEDS_PRIVILEGE', `${action} requires administrator rights.`, {
    hint: 'Run this from the Turink Toys app, or prefix the command with "sudo" in a terminal.',
    retryable: false,
  });
}

// A rule in /etc/sudoers.d can let a fixed command run as root without a
// password. -n makes sudo stop instead of prompting when no rule lets the
// command through, so a missing or broken rule surfaces as NEEDS_PRIVILEGE
// rather than a process waiting on a prompt nobody can see.
async function sudoWithoutPassword(domain, file, args) {
  assertAllowed(domain);
  try {
    return await run('/usr/bin/sudo', ['-n', file, ...args]);
  } catch (err) {
    const stderr = String(err.stderr || '');
    if (stderr.startsWith('sudo:')) {
      fail('NEEDS_PRIVILEGE', `sudo did not let ${file} run without a password: ${stderr.trim()}`, {
        hint: 'The rule that allows it is missing or not in effect. Run the command with sudo, or set the access up again.',
        retryable: false,
      });
    }
    throw err;
  }
}

module.exports = { requireRoot, sudoWithoutPassword, isRoot, ALLOWED_DOMAINS };
