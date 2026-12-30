'use strict';

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { execFileSync, spawnSync } = require('child_process');
const { tempDir } = require('../../core/test/temp');
const { readConfig, withSigning } = require('../../../scripts/signing');

const dir = tempDir('turink-signing-test-');
const run = (command, args) => execFileSync(command, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });

function certificate() {
  const at = (name) => path.join(dir, name);
  fs.writeFileSync(at('c.cnf'), '[req]\ndistinguished_name=dn\nx509_extensions=v3\nprompt=no\n[dn]\nCN=Signing Test\n[v3]\nkeyUsage=critical,digitalSignature\nextendedKeyUsage=critical,codeSigning\n');
  run('/usr/bin/openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-sha256', '-nodes', '-days', '2', '-config', at('c.cnf'), '-keyout', at('k.pem'), '-out', at('c.pem')]);
  run('/usr/bin/openssl', ['pkcs12', '-export', '-inkey', at('k.pem'), '-in', at('c.pem'), '-out', at('test.p12'), '-passout', 'pass:test']);
  fs.writeFileSync(at('signing.properties'), 'p12File=test.p12\np12Password=test\n');
  return at('signing.properties');
}

function bundle(name, content) {
  const app = path.join(dir, `${name}.app`);
  fs.mkdirSync(path.join(app, 'Contents', 'MacOS'), { recursive: true });
  fs.writeFileSync(path.join(app, 'Contents', 'MacOS', 'tool'), `#!/bin/sh\necho ${content}\n`, { mode: 0o755 });
  fs.writeFileSync(
    path.join(app, 'Contents', 'Info.plist'),
    '<plist version="1.0"><dict><key>CFBundleIdentifier</key><string>toys.turink.test</string><key>CFBundleExecutable</key><string>tool</string></dict></plist>'
  );
  return app;
}

// A script as the executable also yields a "host" line, so the one is picked out.
const requirement = (app) => /designated => (.*)/.exec(run('/usr/bin/codesign', ['-d', '-r-', app]))[1];

test('without a configured certificate the build is signed ad hoc', () => {
  assert.equal(readConfig({ env: {}, root: dir }), null);
  const app = bundle('AdHoc', 'one');
  withSigning((sign) => sign(app), null);
  assert.match(requirement(app), /^cdhash /);
});

test('a configured certificate that cannot be used stops the build', () => {
  const env = (file) => ({ env: { TURINK_TOYS_MAC_SIGNING_PROPERTIES: file }, root: dir });
  assert.throws(() => readConfig(env(path.join(dir, 'missing.properties'))), /does not exist/);
  fs.writeFileSync(path.join(dir, 'empty.properties'), 'p12File=\n');
  assert.throws(() => readConfig(env(path.join(dir, 'empty.properties'))), /must set/);
  fs.writeFileSync(path.join(dir, 'lost.properties'), 'p12File=lost.p12\np12Password=x\n');
  assert.throws(() => readConfig(env(path.join(dir, 'lost.properties'))), /certificate file does not exist/);
});

test('two different builds signed with one certificate are the same application', () => {
  fs.writeFileSync(path.join(dir, 'local.properties'), `turinkToys.macSigningProperties=${certificate()}\n`);
  const config = readConfig({ env: {}, root: dir });
  const keychains = run('/usr/bin/security', ['list-keychains']);
  const [first, second] = [bundle('First', 'one'), bundle('Second', 'two')];
  withSigning((sign) => [first, second].forEach((app) => sign(app)), config);
  const check = spawnSync('/usr/bin/codesign', ['--verify', `-R=${requirement(first)}`, second]);
  assert.equal(check.status, 0, String(check.stderr));
  assert.match(requirement(first), /^identifier "toys\.turink\.test" and certificate /);
  assert.equal(run('/usr/bin/security', ['list-keychains']), keychains);
});
