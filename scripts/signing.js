'use strict';

const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

// Signs what the build produces. macOS ties a granted permission, such as Full
// Disk Access, to the identity in the signature. Ad hoc signatures have none, so
// each build counts as a different application and is asked for again. Signed
// with one certificate, every version is the same application.
//
// The certificate is self-made. It does not make the build notarised, and it is
// not trusted by the system, which signing and permissions do not require.
//
// The properties file that names it is found as for the Android release: the
// TURINK_TOYS_MAC_SIGNING_PROPERTIES variable, or turinkToys.macSigningProperties
// in local.properties at the root, which git ignores. It holds p12File, relative
// to its own folder, and p12Password. Without either the build is signed ad hoc,
// so anyone can still build from the source. A path or value that is wrong stops
// the build instead.

const ROOT = path.resolve(__dirname, '..');
const CODESIGN = '/usr/bin/codesign';
const SECURITY = '/usr/bin/security';

function readProperties(file) {
  const values = {};
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const match = /^\s*([^#!\s=][^=]*?)\s*=\s*(.*?)\s*$/.exec(line);
    if (match) values[match[1]] = match[2];
  }
  return values;
}

// The certificate to sign with, or null when none is configured.
function readConfig({ env = process.env, root = ROOT } = {}) {
  const local = path.join(root, 'local.properties');
  const file =
    env.TURINK_TOYS_MAC_SIGNING_PROPERTIES ||
    (fs.existsSync(local) && readProperties(local)['turinkToys.macSigningProperties']) ||
    null;
  if (!file) return null;
  if (!fs.existsSync(file)) throw new Error(`The signing properties file does not exist: ${file}`);
  const { p12File, p12Password } = readProperties(file);
  if (!p12File || !p12Password) throw new Error(`${file} must set p12File and p12Password`);
  const p12 = path.resolve(path.dirname(file), p12File);
  if (!fs.existsSync(p12)) throw new Error(`The certificate file does not exist: ${p12}`);
  return { p12, password: p12Password };
}

const quiet = (command, args) => execFileSync(command, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });

// Calls `work` with a function that signs a bundle. The certificate is held in a
// keychain of its own for as long as that takes, so the person's keychains and
// their search list are left alone.
function withSigning(work, config = readConfig()) {
  if (!config) return work((bundle, args = []) => quiet(CODESIGN, ['--force', ...args, '--sign', '-', bundle]));

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'turink-signing-'));
  const keychain = path.join(dir, 'signing.keychain-db');
  const password = crypto.randomBytes(24).toString('hex');
  try {
    quiet(SECURITY, ['create-keychain', '-p', password, keychain]);
    quiet(SECURITY, ['set-keychain-settings', keychain]);
    quiet(SECURITY, ['unlock-keychain', '-p', password, keychain]);
    quiet(SECURITY, ['import', config.p12, '-k', keychain, '-P', config.password, '-f', 'pkcs12', '-T', CODESIGN]);
    // Without this macOS asks in a window whether codesign may use the key.
    quiet(SECURITY, ['set-key-partition-list', '-S', 'apple-tool:,apple:', '-s', '-k', password, keychain]);
    const found = /^SHA-1 hash: ([0-9A-F]{40})$/m.exec(quiet(SECURITY, ['find-certificate', '-a', '-Z', keychain]));
    if (!found) throw new Error(`${config.p12} holds no certificate`);
    return work((bundle, args = []) =>
      quiet(CODESIGN, ['--force', ...args, '--timestamp=none', '--keychain', keychain, '--sign', found[1], bundle])
    );
  } finally {
    try {
      quiet(SECURITY, ['delete-keychain', keychain]);
    } catch {
      // Never created; the folder goes either way.
    }
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

module.exports = { readConfig, withSigning };
