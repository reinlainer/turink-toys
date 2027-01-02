'use strict';

const test = require('node:test');
const assert = require('node:assert');

const net = require('net');
const { tempDir } = require('./temp');

// A home folder of its own, set before anything reads it.
process.env.HOME = tempDir('turink-claude-mail-');

const core = require('../src/index');
const settings = require('../src/kernel/settings');
const login = require('../src/tasks/claude/login-mail');
const accounts = require('../src/tasks/claude/mail-accounts');
const server = require('../src/tasks/claude/mail-server');
const { fakeKeychain } = require('./fake-keychain');
const { message, b64, fakeServer, account, assertReadOnly } = require('./fake-imap');

// The mails below are made up after the known shape of Claude's own.

const NOW = Date.UTC(2026, 11, 22, 5, 0, 0);
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function internal(minutesAgo) {
  const d = new Date(NOW - minutesAgo * 60000);
  const two = (n) => String(n).padStart(2, '0');
  return `${two(d.getUTCDate())}-${MONTHS[d.getUTCMonth()]}-${d.getUTCFullYear()} ${two(d.getUTCHours())}:${two(d.getUTCMinutes())}:${two(d.getUTCSeconds())} +0000`;
}

function mail(uid, minutesAgo, { from = 'Claude <no-reply@mail.anthropic.com>', subject = 'Sign in', body = '', html = false, seen = false }) {
  return {
    uid,
    seen,
    internal: internal(minutesAgo),
    source: message(
      [`From: ${from}`, 'To: me@example.test', `Subject: =?UTF-8?B?${b64(subject)}?=`, `Content-Type: text/${html ? 'html' : 'plain'}; charset=utf-8`, 'Content-Transfer-Encoding: base64'],
      b64(body)
    ),
  };
}

async function check(messages, options = {}) {
  const imap = await fakeServer({ messages });
  try {
    return { ...(await login.check(account(imap.port), { now: NOW, timeout: 5000, ...options })), commands: imap.commands };
  } finally {
    imap.close();
  }
}

const LINK = 'https://claude.ai/magic-link#abc:def';
const button = (link) => ({ html: true, body: `<h1>Sign in</h1><a href="${link}">Log in</a><a href="https://claude.ai/help">Help</a>` });

test('the sign-in mail gives its link, asked for in the app or elsewhere', async () => {
  for (const link of [LINK, 'https://claude.ai/magic-link?client=desktop_app#abc:ZGVm==']) {
    const { mail: found, uidNext, commands } = await check([
      mail(7, 1, { from: 'Anthropic <no-reply-x7Kq2@mail.anthropic.com>', subject: 'Claude의 보안 링크', ...button(link.replace(/=/g, '&#x3D;')) }),
    ]);
    assert.deepEqual(found, { uid: 7, received: NOW - 60000, link });
    assert.equal(uidNext, 8);
    assertReadOnly(commands);
  }
  assert.equal((await check([mail(1, 1, { body: `Open ${LINK}.` })])).mail.link, LINK);
});

test('only a complete link on claude.ai itself counts', () => {
  assert.ok(login.isSignInLink(LINK));
  for (const url of [
    'https://claude.ai/magic-link#a',
    'https://claude.ai/magic-link#a:b:c',
    'https://claude.ai/magic-link?client=desktop_app',
    'https://claude.ai/other#a:b',
    'https://claude.ai:8443/magic-link#a:b',
    'https://someone@claude.ai/magic-link#a:b',
    'https://www.claude.ai/magic-link#a:b',
    'https://claude.ai.example.test/magic-link#a:b',
    'http://claude.ai/magic-link#a:b',
    'claude.ai',
  ]) assert.ok(!login.isSignInLink(url), url);
});

test('the notice about a new device and mail from others are not sign-in mail', async () => {
  const { mail: found, commands } = await check([
    mail(1, 2, { subject: 'Security alert: new trusted device', ...button('https://claude.ai/settings/account') }),
    mail(2, 1, { from: 'Claude <login@anthropic.com.example.test>', ...button(LINK) }),
    mail(3, 1, { from: '"Claude" <a@notclaude.ai>', ...button(LINK) }),
  ]);
  assert.equal(found, null);
  assert.equal(commands.filter((c) => /BODY\.PEEK\[\]/i.test(c)).length, 1, 'the bodies of other mails are never downloaded');
});

test('of the unread mails from the last ten minutes the newest with a link is given', async () => {
  const link = (n) => ({ body: `https://claude.ai/magic-link#n:${n}` });
  const mails = [mail(1, 11, link(1)), mail(2, 9, link(2)), mail(3, 5, link(3)), mail(4, 4, { ...link(4), seen: true }), mail(5, 1, { body: 'Security alert' })];
  assert.equal((await check(mails)).mail.uid, 3);
  assert.equal((await check(mails.slice(0, 2))).mail.uid, 2);
  assert.equal((await check(mails.slice(0, 1))).mail, null);
});

test('a mail that was read counts when every one is asked for, and stays as it was', async () => {
  const { mail: found, commands } = await check([mail(1, 3, { body: LINK }), mail(2, 1, { body: LINK, seen: true })], { read: true });
  assert.equal(found.uid, 2);
  assertReadOnly(commands);
});

test('six digits on a line of their own are a code, unless a newer mail has a link', async () => {
  const html = { html: true, body: '<h1>Sign in</h1><p>Enter this code:</p><p><b>482913</b></p><p>548 Market St, PMB 90375, San Francisco, CA 94104</p>' };
  assert.deepEqual((await check([mail(1, 1, html)])).code, { uid: 1, received: NOW - 60000, code: '482913' });
  assert.equal((await check([mail(1, 1, { body: 'Your order 482913 is on its way.' })])).code, null);
  const older = await check([mail(1, 2, html), mail(2, 1, { body: LINK })]);
  assert.deepEqual([older.mail.uid, older.code], [2, null]);
});

test('a link for an account of someone else is passed over', async () => {
  const { user } = account(1);
  const link = (address) => ({ body: `https://claude.ai/magic-link#n:${Buffer.from(address).toString('base64')}` });
  const passed = await check([mail(1, 1, link('someone@else.example.test'))]);
  assert.equal(passed.mail, null);
  assert.ok(passed.other > NOW - 2 * 60 * 1000, 'it is not said that one was passed over');
  assert.equal((await check([mail(1, 1, link(user.replace('@', '+work@')))])).mail.uid, 1);
  assert.equal((await check([mail(1, 1, link(user.toUpperCase()))])).mail.uid, 1);
  assert.equal((await check([mail(1, 2, link(user)), mail(2, 1, link('someone@else.example.test'))])).mail.uid, 1);
});

test('only Claude addresses count as Claude', () => {
  for (const host of ['anthropic.com', 'mail.anthropic.com', 'claude.ai', 'Email.Claude.com']) assert.ok(login.isClaudeHost(host), host);
  for (const host of ['notanthropic.com', 'claude.ai.example.test', '', undefined]) assert.ok(!login.isClaudeHost(host), String(host));
});

test('an account that asks for encryption never falls back to a plain connection', async () => {
  const imap = await fakeServer({ messages: [mail(1, 1, {})] });
  try {
    for (const security of ['tls', 'starttls']) {
      await assert.rejects(login.check({ ...account(imap.port), security }, { now: NOW, timeout: 1500 }), security);
    }
    assert.ok(!imap.commands.includes('LOGIN'), 'the password was sent without encryption');
  } finally {
    imap.close();
  }
});

test('a server that goes silent after the greeting is let go at the deadline', async () => {
  const silent = await listen((socket) => socket.write('* OK ready\r\n'));
  const began = Date.now();
  await assert.rejects(login.check(account(silent.port), { now: NOW, timeout: 5000, deadline: 300 }));
  assert.ok(Date.now() - began < 3000);
  silent.close();
});

// ------------------------------------------------------------- servers

function listen(answer) {
  return new Promise((resolve) => {
    const listener = net.createServer((socket) => {
      socket.on('error', () => {});
      answer(socket);
    });
    listener.listen(0, '127.0.0.1', () => resolve({ port: listener.address().port, close: () => listener.close() }));
  });
}

test('a server is asked how it takes connections without the account', async () => {
  const heard = [];
  const plain = (capability) => (socket) => {
    socket.write('* OK ready\r\n');
    socket.on('data', (chunk) => {
      heard.push(String(chunk));
      socket.write(`* CAPABILITY IMAP4rev1${capability}\r\na OK done\r\n`);
    });
  };
  const closed = await listen(() => {});
  closed.close();
  for (const [capability, security] of [['', 'none'], [' STARTTLS', 'starttls']]) {
    const imap = await listen(plain(capability));
    const ports = { tls: closed.port, plain: imap.port };
    assert.deepEqual(await server.probe('127.0.0.1', { timeout: 1500, ports }), { ok: true, security, port: imap.port });
    imap.close();
  }
  assert.deepEqual([...new Set(heard)], ['a CAPABILITY\r\n']);
  const silent = await listen(() => {});
  assert.deepEqual(await server.probe('127.0.0.1', { timeout: 200, ports: { tls: closed.port, plain: silent.port } }), { ok: false, code: 'MAIL_CONNECT_FAILED' });
  silent.close();
});

test('the server is filled in for a known service and a domain already in use', () => {
  const work = { user: 'a@work.example.test', server: 'mx.example.test', port: 143, security: 'none' };
  assert.deepEqual(server.suggest('me@gmail.com', []), { server: 'imap.gmail.com', port: 993, security: 'tls' });
  assert.deepEqual(server.suggest('b@Work.Example.Test ', [work]), { server: 'mx.example.test', port: 143, security: 'none' });
  for (const user of ['', 'me', 'me@', 'me@elsewhere.example.test', 'me@constructor']) assert.equal(server.suggest(user, [work]), null, user);
});

// ------------------------------------------------------------- accounts

const first = { user: 'a@example.test', password: 'pä"ss\\ word', server: 'imap.example.test', port: '993', security: 'tls' };

test('accounts live in an item of their own and are deleted once no Claude uses them', () => {
  const keychain = fakeKeychain(accounts);
  const a = accounts.save(first).id;
  const b = accounts.save({ ...first, user: 'b@example.test', port: 143, security: 'none' }).id;
  assert.deepEqual(accounts.read().map((x) => [x.user, x.password, x.port, x.security]), [
    ['a@example.test', first.password, 993, 'tls'],
    ['b@example.test', first.password, 143, 'none'],
  ]);
  assert.equal(accounts.save({ ...first, user: 'A@example.test', password: 'new' }).id, a, 'the same address is one account');

  accounts.link('claude-2', a);
  accounts.link('claude-3', a);
  accounts.link('claude-3', b);
  assert.deepEqual(accounts.links(), { 'claude-2': a, 'claude-3': b });
  assert.equal(accounts.read().length, 2, 'an account another Claude uses was deleted');
  accounts.link('claude-2');
  assert.deepEqual(accounts.read().map((x) => x.id), [b]);
  assert.ok(!JSON.stringify(settings.read()).includes('@'), 'an address was written to the settings');

  for (const { args, input } of keychain.calls) {
    assert.ok(!args.join(' ').includes(first.password), 'a password reached the arguments of a process');
    assert.ok(![...args, input].some((part) => /turink-toys\.mail\b/.test(part)), 'the item of the mail tasks was touched');
  }
});

test('a failed write, a locked keychain and too many accounts overwrite nothing', () => {
  const keychain = fakeKeychain(accounts);
  accounts.save(first);
  const kept = keychain.secret;
  const other = { ...first, user: 'b@example.test' };
  keychain.refuse = true;
  assert.deepEqual(accounts.save(other), { ok: false, code: 'NOT_SAVED' });
  keychain.refuse = false;
  keychain.locked = true;
  assert.deepEqual(accounts.save(other), { ok: false, code: 'NOT_SAVED' });
  keychain.locked = false;
  assert.deepEqual(accounts.save({ ...other, password: 'x'.repeat(4000) }), { ok: false, code: 'TOO_MANY' });
  assert.equal(keychain.secret, kept);
});

test('the first field that cannot be stored is named', () => {
  const field = (change) => accounts.check({ ...first, ...change })?.field ?? null;
  assert.equal(field({}), null);
  for (const user of ['', 'me', 'me@', 'me@example', 'a b@example.test', 'a@b@example.test']) assert.equal(field({ user }), 'email', user);
  assert.equal(field({ password: '' }), 'password');
  assert.equal(field({ server: 'not a host' }), 'server');
  assert.equal(field({ port: '0' }), 'port');
  assert.equal(field({ security: undefined }), 'security');
});

test('a keychain that is locked at the first start does not lose the earlier account', () => {
  settings.set('claude.mail', null);
  const keychain = fakeKeychain(accounts);
  const { id } = accounts.save(first);
  keychain.locked = true;
  accounts.adopt([{ id: 'claude-2' }]);
  keychain.locked = false;
  accounts.adopt([{ id: 'claude-2' }]);
  assert.deepEqual(accounts.links(), { 'claude-2': id });
});

test('an account that cannot be deleted while the keychain is locked goes later', () => {
  settings.set('claude.mail', {});
  const keychain = fakeKeychain(accounts);
  accounts.link('claude-2', accounts.save(first).id);
  keychain.locked = true;
  accounts.prune([]);
  assert.deepEqual(accounts.links(), {});
  keychain.locked = false;
  assert.equal(accounts.read().length, 1);
  accounts.prune([]);
  assert.deepEqual([accounts.read(), settings.get('claude.mailLeft', null)], [[], []]);
});

test('one account from an earlier build goes to the one Claude that was added, once', () => {
  const start = (saved, claudes) => {
    settings.set('claude.mail', null);
    fakeKeychain(accounts);
    for (const user of saved) accounts.save({ ...first, user });
    accounts.adopt(claudes.map((id) => ({ id })));
    return accounts.links();
  };
  const linked = start(['a@example.test'], ['claude-2']);
  assert.deepEqual(linked, { 'claude-2': accounts.read()[0].id });
  accounts.link('claude-2');
  accounts.save(first);
  accounts.adopt([{ id: 'claude-2' }]);
  assert.deepEqual(accounts.links(), {}, 'an address taken away came back');
  assert.deepEqual(start(['a@example.test', 'b@example.test'], ['claude-2']), {});
  assert.deepEqual(start(['a@example.test'], ['claude-2', 'claude-3']), {});
});

test('no task leads to an address, a password or a link', () => {
  for (const task of core.registry.all()) {
    if (task.domain !== 'claude') continue;
    assert.equal(task.mcp, false, `${task.id} is offered to agents`);
    assert.doesNotMatch(JSON.stringify([task.input, task.output]), /password|mail|sign-in link/i, task.id);
  }
});
