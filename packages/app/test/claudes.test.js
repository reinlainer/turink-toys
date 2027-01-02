'use strict';

const { test, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { tempDir } = require('../../core/test/temp');
const { fakeKeychain } = require('../../core/test/fake-keychain');

// A home folder of its own, and stand-ins for the Claudes, the mailbox, the
// keychain and the clock. No Claude, mail server or keychain is touched.
process.env.HOME = tempDir('turink-claudes-');

const core = require('../../core/src/index');
const { create } = require('../src/claudes');

const { store, windows, accounts, login } = core.claude;
const SECOND = 1000;
const MINUTE = 60 * SECOND;
const EMAIL = 'a@example.test';
const WHERE = { server: 'imap.example.test', port: '993', security: 'tls' };

let clock; // the mocked timers
let processes;
let mailbox; // { mail, uidNext } or an error, by address
let looks; // the addresses looked in
let sent; // [target, link] handed to a Claude
let answer; // what the Claude's helper says to a link
let notices;
let opened; // links opened in the browser
let idle;
let claudes;

const now = () => Date.now();
const idOf = (args) => (args[1] === 'default' ? 'default' : path.basename(args[1]));

beforeEach((t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1_800_000_000_000 });
  clock = t.mock.timers;
  fs.rmSync(store.ROOT, { recursive: true, force: true });
  fs.rmSync(core.settings.FILE, { force: true });
  fakeKeychain(accounts);
  processes = {};
  mailbox = {};
  looks = [];
  sent = [];
  answer = { result: 'sent' };
  notices = [];
  opened = [];
  idle = 0;
  windows.call = async (args, input) => {
    if (args[0] === 'list') return listing();
    const id = idOf(args);
    if (args[0] === 'show') {
      if (!processes[id]) return { result: 'missing' };
      front(id);
      return { result: 'shown' };
    }
    if (args[0] === 'launch') {
      processes[id] = {};
      front(id);
      return { result: 'launched' };
    }
    sent.push([id, input, args]);
    return typeof answer === 'function' ? answer(id) : answer;
  };
  login.check = async (account) => {
    looks.push(account.user);
    const found = mailbox[account.user] || { mail: null, uidNext: 1 };
    if (found instanceof Error) throw found;
    return found;
  };
  core.mail.client.verify = async () => {};
  claudes = create({ core, onChange: () => {}, onNotice: (notice) => notices.push([notice.id, notice.code]), openLink: (link) => opened.push(link), idleSeconds: () => idle });
});

afterEach(() => claudes.stop());

function listing() {
  return {
    app: '/Applications/Claude.app',
    processes: Object.entries(processes).map(([id, { front: isFront }], i) => ({ pid: i + 1, isDefault: id === 'default', folder: id === 'default' ? null : store.folderOf(id), front: Boolean(isFront) })),
  };
}

function front(id) {
  for (const [other, item] of Object.entries(processes)) item.front = other === id;
}

const settle = async () => {
  for (let i = 0; i < 20; i += 1) await new Promise(setImmediate);
};

async function pass(ms) {
  for (let left = ms; left > 0; left -= SECOND) {
    clock.tick(Math.min(SECOND, left));
    await settle();
  }
}

// Brings a Claude to the front the way the person does it, outside the app.
async function goTo(id) {
  processes[id] ||= {};
  front(id);
  claudes.update(listing());
  await settle();
}

async function signIn(id) {
  fs.writeFileSync(store.configOf(id), JSON.stringify({ 'oauth:tokenCacheV2': 'x' }));
  claudes.update();
  await settle();
}

const add = async (name, email = EMAIL, more = { password: 'pw', ...WHERE }) => {
  const made = await claudes.save({ name, email, ...more });
  await settle();
  return made;
};
const row = (id) => claudes.snapshot().claudes.find((item) => item.id === id);
const mail = (uid, received = now()) => ({ mail: { uid, received, link: `https://claude.ai/magic-link#n:${uid}` }, uidNext: uid + 1 });

async function waiting() {
  claudes.start();
  claudes.update(listing());
  const { id } = await add('Work');
  assert.equal(row(id).state, 'waiting');
  return id;
}

test('a new Claude starts, and the mail that arrives for it signs it in once', async () => {
  const id = await waiting();
  assert.deepEqual([row(id).name, row(id).email], ['Work', EMAIL]);
  mailbox[EMAIL] = mail(5);
  await pass(10 * SECOND);
  assert.equal(row(id).state, 'signing');
  await pass(30 * SECOND);
  assert.deepEqual(sent.map(([to, link]) => [to, link]), [[id, 'https://claude.ai/magic-link#n:5']]);
  assert.ok(!JSON.stringify([sent[0][2], claudes.snapshot(), notices]).includes('magic-link'), 'the link left by another way');
  await signIn(id);
  assert.equal(row(id).state, 'running');
  assert.deepEqual(notices, [[id, 'SIGNED_IN']]);
});

test('a Claude that is signed in, off or unreadable is never sent a link', async () => {
  const id = await waiting();
  mailbox[EMAIL] = mail(5);
  // Each happens after the mailbox was looked in and before the link is sent.
  const between = async (change) => {
    const list = windows.call;
    windows.call = async (args, input) => {
      if (args[0] === 'list') change();
      return list(args, input);
    };
    await pass(10 * SECOND);
    windows.call = list;
    assert.deepEqual(sent, []);
  };
  await between(() => fs.writeFileSync(store.configOf(id), '{ half'));
  // Settings caught half written do not restart the wait, so the mail still counts.
  fs.rmSync(store.configOf(id));
  claudes.update();
  await between(() => fs.writeFileSync(store.configOf(id), JSON.stringify({ 'oauth:tokenCacheV2': 'x' })));
  assert.equal(row(id).state, 'running');
  fs.rmSync(store.configOf(id));
  await goTo(id);
  mailbox[EMAIL] = mail(6);
  await between(() => delete processes[id]);
  assert.equal(row(id).state, 'off');
});

test('nothing is sent while it is unknown which Claudes run, and the mail is not lost', async () => {
  const id = await waiting();
  mailbox[EMAIL] = mail(5);
  const call = windows.call;
  windows.call = async (args, input) => {
    if (args[0] === 'list') throw new Error('no helper');
    return call(args, input);
  };
  await pass(20 * SECOND);
  assert.deepEqual(sent, []);
  windows.call = call;
  await pass(10 * SECOND);
  assert.deepEqual(sent.map(([to]) => to), [id]);
});

test('mail from before the Claude began waiting is left alone', async () => {
  mailbox[EMAIL] = mail(5, now() - MINUTE);
  const id = await waiting();
  await pass(30 * SECOND);
  assert.deepEqual(sent, []);
  assert.equal(row(id).state, 'waiting');
  // The mail server's clock may run behind; a mail that was not there at the
  // first look is new all the same.
  mailbox[EMAIL] = mail(6, now() - 5 * MINUTE);
  await pass(10 * SECOND);
  assert.equal(sent.length, 1);
});

test('the same mail is never sent twice, and a newer one is', async () => {
  const id = await waiting();
  mailbox[EMAIL] = mail(5);
  await pass(2 * MINUTE);
  assert.equal(sent.length, 1);
  assert.deepEqual(notices, [[id, 'NOT_SIGNED_IN']]);
  assert.deepEqual([row(id).state, row(id).problem], ['waiting', 'NOT_SIGNED_IN']);
  // Signed in by hand and out again, the old mail still counts as used.
  await signIn(id);
  fs.rmSync(store.configOf(id));
  await goTo(id);
  await pass(20 * SECOND);
  assert.equal(sent.length, 1);
  mailbox[EMAIL] = mail(6);
  await pass(10 * SECOND);
  assert.equal(sent.length, 2);
  assert.equal(row(id).problem, null);
});

test('of two that wait on one address, the one in front last gets the mail', async () => {
  const first = await waiting();
  const second = (await add('Other', EMAIL, WHERE)).id;
  await goTo(first);
  await pass(SECOND);
  await goTo(second);
  await pass(SECOND);
  await goTo('default');
  mailbox[EMAIL] = mail(5);
  await pass(10 * SECOND);
  assert.deepEqual(sent.map(([to]) => to), [second]);
  assert.equal(accounts.read().length, 1, 'one address is stored once');
});

test('the Claude is chosen when the link is sent, not when the mailbox was opened', async () => {
  const first = await waiting();
  const second = (await add('Other', EMAIL, WHERE)).id;
  await pass(SECOND);
  await goTo(first);
  await pass(SECOND);
  let arrived;
  const check = login.check;
  login.check = () => new Promise((resolve) => (arrived = resolve));
  await pass(10 * SECOND);
  await goTo(second);
  login.check = check;
  arrived(mail(5));
  await settle();
  assert.deepEqual(sent.map(([to]) => to), [second]);
});

test('a second mail asked for in the same Claude never goes to another one', async () => {
  const first = await waiting();
  await add('Other', EMAIL, WHERE);
  await pass(SECOND);
  await goTo(first);
  mailbox[EMAIL] = mail(5);
  await pass(10 * SECOND);
  mailbox[EMAIL] = mail(6);
  await pass(20 * SECOND);
  assert.deepEqual(sent.map(([to]) => to), [first, first]);
});

test('one mail that two addresses receive is sent once', async () => {
  await waiting();
  await add('Other', 'alias@example.test', { password: 'pw', ...WHERE });
  mailbox[EMAIL] = mail(5);
  mailbox['alias@example.test'] = mail(5);
  await pass(30 * SECOND);
  assert.equal(sent.length, 1);
});

test('a late answer says nothing about a Claude or an account that moved on', async () => {
  const id = await waiting();
  let answer;
  login.check = () => new Promise((resolve, reject) => (answer = reject));
  await pass(10 * SECOND);
  const old = answer;
  await claudes.save({ id, name: 'Work', email: EMAIL, password: 'right', ...WHERE });
  old(Object.assign(new Error('no'), { code: 'MAIL_LOGIN_FAILED' }));
  await settle();
  assert.equal(row(id).problem, null, 'the old password was held against the new one');
  assert.deepEqual(notices, []);

  await signIn(id);
  answer(Object.assign(new Error('no'), { code: 'MAIL_CONNECT_FAILED' }));
  await settle();
  assert.deepEqual([row(id).state, row(id).problem], ['running', null]);
});

test('a server that stops answering is given up and holds up no other', async () => {
  const id = await waiting();
  const other = (await add('Other', 'b@example.test', { password: 'pw', ...WHERE })).id;
  const check = login.check;
  login.check = (account) => (account.user === EMAIL ? new Promise(() => {}) : check(account));
  looks = [];
  await pass(50 * SECOND);
  assert.ok(looks.length >= 4, String(looks.length));
  assert.equal(row(id).problem, 'MAIL_CONNECT_FAILED');
  assert.equal(row(other).problem, null);
});

test('one refused password is tried once, however many Claudes use it', async () => {
  const id = await waiting();
  await add('Other', EMAIL, WHERE);
  mailbox[EMAIL] = Object.assign(new Error('no'), { code: 'MAIL_LOGIN_FAILED' });
  looks = [];
  await pass(MINUTE);
  delete processes[id];
  claudes.update(listing());
  await goTo(id);
  await pass(MINUTE);
  assert.equal(looks.length, 1);
  assert.equal(notices.length, 1);
});

test('the mailbox is looked in for ten minutes after the Claude was in front, and never without need', async () => {
  const id = await waiting();
  await goTo('default');
  looks = [];
  await pass(MINUTE);
  assert.equal(looks.length, 6);
  await pass(10 * MINUTE);
  looks = [];
  await pass(5 * MINUTE);
  assert.deepEqual(looks, [], 'it went on after ten minutes');
  await goTo(id);
  assert.equal(looks.length, 1, 'coming back did not look at once');
  // Left in front, it goes on while someone is at the Mac and stops when not.
  await pass(15 * MINUTE);
  assert.ok(looks.length > 85, String(looks.length));
  idle = 60 * 60;
  await pass(11 * MINUTE);
  looks = [];
  await pass(5 * MINUTE);
  assert.deepEqual(looks, []);
  idle = 0;
  await pass(10 * SECOND);
  assert.equal(looks.length, 1);
  await signIn(id);
  looks = [];
  await pass(MINUTE);
  assert.deepEqual(looks, [], 'a signed-in Claude needs no mail');
});

test('a refused password is tried once, told once, and again only when asked', async () => {
  const id = await waiting();
  mailbox[EMAIL] = Object.assign(new Error('no'), { code: 'MAIL_LOGIN_FAILED' });
  looks = [];
  await pass(5 * MINUTE);
  assert.equal(looks.length, 1);
  assert.equal(row(id).problem, 'MAIL_LOGIN_FAILED');
  assert.deepEqual(notices, [[id, 'MAIL_LOGIN_FAILED']]);
  delete mailbox[EMAIL];
  await claudes.retry(id);
  await settle();
  assert.equal(looks.length, 2);
  assert.equal(row(id).problem, null);
});

test('a server out of reach is asked again, and told only when it stays so', async () => {
  const id = await waiting();
  mailbox[EMAIL] = Object.assign(new Error('no'), { code: 'MAIL_CONNECT_FAILED' });
  await pass(10 * SECOND);
  assert.equal(row(id).problem, 'MAIL_CONNECT_FAILED');
  assert.deepEqual(notices, []);
  await pass(MINUTE);
  assert.deepEqual(notices, [[id, 'MAIL_CONNECT_FAILED']]);
  mailbox[EMAIL] = mail(5);
  await pass(10 * SECOND);
  assert.equal(sent.length, 1);
});

test('a link macOS held back is sent when the person tries again', async () => {
  const id = await waiting();
  mailbox[EMAIL] = mail(5);
  answer = { result: 'denied' };
  await pass(MINUTE);
  assert.equal(sent.length, 1);
  assert.equal(row(id).problem, 'NOT_ALLOWED');
  await claudes.retry(id);
  await settle();
  assert.deepEqual([sent.length, row(id).problem], [2, 'NOT_ALLOWED']);
  answer = { result: 'sent' };
  await claudes.retry(id);
  await settle();
  assert.equal(sent.length, 3);
  assert.equal(row(id).state, 'signing');
});

test('after the person allows it, the state is asked again before the link goes', async () => {
  const id = await waiting();
  mailbox[EMAIL] = mail(5);
  answer = () => {
    answer = { result: 'sent' };
    return { result: 'allowed' };
  };
  await pass(10 * SECOND);
  assert.equal(sent.length, 2);
  assert.equal(row(id).state, 'signing');
});

test('a mail is not lost when who runs cannot be told right after the person allows it', async () => {
  const id = await waiting();
  mailbox[EMAIL] = mail(5);
  const call = windows.call;
  let broken = false;
  windows.call = async (args, input) => {
    if (args[0] === 'list' && broken) {
      broken = false;
      throw new Error('no');
    }
    return call(args, input);
  };
  answer = () => {
    broken = true;
    answer = { result: 'sent' };
    return { result: 'allowed' };
  };
  await pass(20 * SECOND);
  assert.equal(sent.length, 2);
  assert.equal(row(id).state, 'signing');
});

test('a mail never goes to a Claude that began waiting after it arrived', async () => {
  const first = await waiting();
  const second = (await add('Other', EMAIL, WHERE)).id;
  delete processes[second];
  await goTo(first);
  mailbox[EMAIL] = mail(5);
  let decide;
  answer = () => new Promise((resolve) => (decide = resolve));
  await pass(20 * SECOND);
  await goTo(second);
  answer = { result: 'sent' };
  decide({ result: 'allowed' });
  await settle();
  assert.deepEqual(sent.map(([to]) => to), [first, first]);
});

test('a refusal does not stop later mails, and an old one is let go', async () => {
  const id = await waiting();
  mailbox[EMAIL] = mail(5);
  answer = { result: 'denied' };
  await pass(10 * SECOND);
  answer = { result: 'sent' };
  await pass(11 * MINUTE);
  await claudes.open(id);
  await settle();
  assert.equal(row(id).problem, null);
  assert.equal(sent.length, 1, 'a link that no longer works was sent');
  mailbox[EMAIL] = mail(6);
  await pass(10 * SECOND);
  assert.equal(sent.length, 2);
});

test('a sign-in mail for another address is said in the row and sent nowhere', async () => {
  const id = await waiting();
  await pass(SECOND);
  mailbox[EMAIL] = { mail: null, other: now(), uidNext: 6 };
  await pass(10 * SECOND);
  assert.deepEqual([row(id).problem, sent, notices], ['OTHER_ADDRESS', [], []]);
  mailbox[EMAIL] = mail(7);
  await pass(10 * SECOND);
  assert.deepEqual([row(id).problem, sent.length], [null, 1]);
});

test('a new name alone does not try a refused password again', async () => {
  const id = await waiting();
  mailbox[EMAIL] = Object.assign(new Error('no'), { code: 'MAIL_LOGIN_FAILED' });
  await pass(10 * SECOND);
  looks = [];
  assert.ok((await claudes.save({ id, name: 'Office', email: EMAIL, ...WHERE })).ok);
  await pass(MINUTE);
  assert.deepEqual([looks.length, row(id).problem], [0, 'MAIL_LOGIN_FAILED']);
});

test('called off while another start or stop is under way, nothing is stored', async () => {
  claudes.start();
  claudes.update(listing());
  let release;
  const other = windows.exclusive('other', () => new Promise((resolve) => (release = resolve)));
  await settle();
  const saving = add('Work');
  await settle();
  await pass(SECOND);
  claudes.cancelSave();
  release();
  await other;
  await pass(SECOND);
  assert.deepEqual(await saving, { ok: false, code: 'CANCELLED' });
  assert.deepEqual([accounts.read(), claudes.snapshot().claudes.length], [[], 1]);
});

test('one signed in by hand while macOS was asking gets no link', async () => {
  const id = await waiting();
  mailbox[EMAIL] = mail(5);
  answer = () => {
    fs.writeFileSync(store.configOf(id), JSON.stringify({ 'oauth:tokenCacheV2': 'x' }));
    return { result: 'allowed' };
  };
  await pass(MINUTE + 20 * SECOND);
  assert.equal(sent.length, 1, 'only the question itself');
  assert.deepEqual([row(id).state, row(id).problem], ['running', null]);
});

test('the minute to sign in begins once macOS has its answer, and coming back tries again', async () => {
  const id = await waiting();
  mailbox[EMAIL] = mail(5);
  let decide;
  answer = () => new Promise((resolve) => (decide = resolve));
  await pass(80 * SECOND);
  assert.equal(row(id).state, 'signing');
  decide({ result: 'denied' });
  await settle();
  assert.equal(row(id).problem, 'NOT_ALLOWED');
  answer = { result: 'sent' };
  await claudes.open(id);
  await settle();
  assert.equal(sent.length, 2);
  assert.equal(row(id).problem, null);
});

test('an old answer about who runs does not undo a newer one', async () => {
  const id = await waiting();
  mailbox[EMAIL] = mail(5);
  const call = windows.call;
  windows.call = async (args, input) => {
    if (args[0] !== 'list') return call(args, input);
    const old = listing();
    delete processes[id];
    claudes.update(listing());
    return old;
  };
  await pass(10 * SECOND);
  assert.deepEqual(sent, []);
  assert.equal(row(id).state, 'off');
});

test('names and addresses are checked before anything is stored', async () => {
  claudes.start();
  claudes.update(listing());
  assert.deepEqual(await claudes.save({ name: 'Claude' }), { ok: false, field: 'name', code: 'CLAUDE_NAME_TAKEN' });
  assert.equal((await claudes.save({ name: 'Work', email: EMAIL, ...WHERE })).field, 'password');
  core.mail.client.verify = async () => {
    throw Object.assign(new Error('no'), { code: 'MAIL_CONNECT_FAILED' });
  };
  assert.deepEqual(await claudes.save({ name: 'Work', email: EMAIL, password: 'pw', ...WHERE }), { ok: false, code: 'MAIL_CONNECT_FAILED' });
  assert.equal(claudes.snapshot().claudes.length, 1);
  assert.deepEqual(accounts.read(), []);
  assert.equal((await claudes.save({ name: 'Work', email: EMAIL, password: 'pw', ...WHERE, skipCheck: true })).ok, true);
});

test('closing the form while its account is checked stores nothing', async () => {
  claudes.start();
  claudes.update(listing());
  core.mail.client.verify = async () => claudes.cancelSave();
  assert.equal((await add('Work')).code, 'CANCELLED');
  assert.equal(claudes.snapshot().claudes.length, 1);
  assert.deepEqual(accounts.read(), []);
});

test('an account is stored only together with its Claude', async () => {
  claudes.start();
  claudes.update(listing());
  // The name is taken from the command line while the account is checked.
  core.mail.client.verify = async () => core.claude.store.add('Work');
  assert.deepEqual(await claudes.save({ name: 'Work', email: EMAIL, password: 'pw', ...WHERE }), { ok: false, code: 'NOT_SAVED' });
  assert.deepEqual(accounts.read(), []);
});

test('a Claude another build took off the list leaves no password behind', async () => {
  const id = await waiting();
  processes = {};
  fs.rmSync(store.folderOf(id), { recursive: true });
  fs.writeFileSync(store.FILE, '{ damaged');
  claudes.refresh();
  assert.equal(accounts.read().length, 1, 'deleted while the list could not be read');
  fs.rmSync(store.FILE);
  claudes.refresh();
  assert.equal(accounts.read().length, 1, 'deleted because the list was gone');
  fs.writeFileSync(store.FILE, '[]');
  claudes.refresh();
  assert.deepEqual([accounts.read(), accounts.links()], [[], {}]);
});

test('folders that cannot be read stop nothing', async () => {
  const load = store.load;
  store.load = () => {
    throw Object.assign(new Error('no'), { code: 'EACCES' });
  };
  try {
    claudes.start();
    claudes.update(listing());
    assert.deepEqual([claudes.snapshot().damaged, claudes.snapshot().claudes.length], [true, 1]);
  } finally {
    store.load = load;
  }
});

test('changing the name keeps the address, and clearing it forgets the password', async () => {
  const id = await waiting();
  core.mail.client.verify = async () => assert.fail('an unchanged account was checked again');
  assert.deepEqual(claudes.suggest(EMAIL), { server: WHERE.server, port: 993, security: 'tls', stored: true });
  assert.equal(claudes.suggest('me@gmail'), null);
  await claudes.save({ id, name: 'Office', email: EMAIL, ...WHERE });
  assert.deepEqual([row(id).name, row(id).email], ['Office', EMAIL]);
  await claudes.save({ id, name: 'Office', email: '' });
  assert.equal(row(id).email, null);
  assert.deepEqual(accounts.read(), []);
});

test('a Claude that does not start says why in its row and can be tried again', async () => {
  claudes.start();
  claudes.update(listing());
  const call = windows.call;
  windows.call = async (args) => (args[0] === 'launch' ? { result: 'error', message: 'no' } : call(args));
  await claudes.open('default');
  assert.deepEqual([row('default').state, row('default').problem], ['off', 'OPEN_FAILED']);
  windows.call = call;
  await claudes.open('default');
  assert.deepEqual([row('default').state, row('default').problem], ['waiting', null]);
});

test('all that are off start with one call', async () => {
  const id = await waiting();
  processes = {};
  claudes.update(listing());
  assert.deepEqual(claudes.snapshot().claudes.map((item) => item.state), ['off', 'off']);
  const all = claudes.openAll();
  assert.deepEqual(claudes.snapshot().claudes.map((item) => item.state), ['starting', 'starting']);
  await all;
  assert.deepEqual(Object.keys(processes).sort(), [id, 'default'].sort());
});

// One that holds a sign-in and runs, as when Claude asks to sign in once more.
async function running(name = 'Work') {
  const { id } = await add(name);
  await signIn(id);
  assert.equal(row(id).state, 'running');
  return id;
}

test('the mail of a Claude that is signed in is looked for when asked, and its link goes to that Claude', async () => {
  claudes.start();
  claudes.update(listing());
  const id = await running();
  mailbox[EMAIL] = { mail: null, uidNext: 1 };
  looks = [];
  await pass(30 * SECOND);
  assert.deepEqual(looks, [], 'nobody asked');
  claudes.checkMail(id);
  await settle();
  assert.equal(row(id).lookup.step, 'looking');
  mailbox[EMAIL] = mail(5, now() + 5 * SECOND);
  await pass(10 * SECOND);
  assert.equal(row(id).lookup.step, 'link');
  assert.deepEqual(sent, [], 'it was sent without being asked');
  await pass(30 * SECOND);
  assert.equal(looks.length, 2, 'the mailbox is left alone once the mail is there');
  await claudes.useMail(id, 'claude');
  assert.deepEqual(sent.map(([to, link]) => [to, link]), [[id, 'https://claude.ai/magic-link#n:5']]);
  assert.equal(row(id).lookup.step, 'sent');
  assert.equal(processes[id].front, true, 'it is not shown');
  assert.ok(!JSON.stringify([claudes.snapshot(), notices]).includes('magic-link'), 'the link left by another way');
  await pass(60 * SECOND);
  assert.equal(row(id).lookup, null);
  assert.equal(row(id).state, 'running');
});

test('a mail looked for can be opened in the browser, and a used one is not offered again', async () => {
  claudes.start();
  claudes.update(listing());
  const id = await running();
  mailbox[EMAIL] = mail(5);
  await claudes.checkMail(id);
  await claudes.useMail(id, 'browser');
  assert.deepEqual([opened, sent, row(id).lookup], [['https://claude.ai/magic-link#n:5'], [], null]);
  await claudes.checkMail(id);
  assert.equal(row(id).lookup.step, 'looking');
  mailbox[EMAIL] = mail(6);
  await pass(10 * SECOND);
  assert.equal(row(id).lookup.step, 'link');
  claudes.stopMail(id);
  await claudes.checkMail(id);
  assert.equal(row(id).lookup.step, 'link', 'one that was not used is lost');
  await pass(10 * MINUTE);
  assert.equal(row(id).lookup, null, 'a link that no longer works is still offered');
});

test('a code in a mail is shown', async () => {
  claudes.start();
  claudes.update(listing());
  const id = await running();
  mailbox[EMAIL] = { mail: null, code: { uid: 3, received: now(), code: '123456' }, uidNext: 4 };
  await claudes.checkMail(id);
  assert.deepEqual(row(id).lookup, { step: 'code', received: now(), code: '123456', problem: null });
});

test('a look that finds no mail or cannot read the mailbox says so and ends', async () => {
  claudes.start();
  claudes.update(listing());
  const id = await running();
  await claudes.checkMail(id);
  await pass(11 * MINUTE);
  assert.equal(row(id).lookup.step, 'none');
  const ended = looks.length;
  await pass(MINUTE);
  assert.equal(looks.length, ended);
  mailbox[EMAIL] = Object.assign(new Error('no'), { code: 'MAIL_LOGIN_FAILED' });
  await claudes.checkMail(id);
  assert.deepEqual([row(id).lookup.step, row(id).lookup.problem], ['problem', 'MAIL_LOGIN_FAILED']);
  mailbox[EMAIL] = Object.assign(new Error('no'), { code: 'MAIL_CONNECT_FAILED' });
  await claudes.checkMail(id);
  assert.equal(row(id).lookup.step, 'looking');
  await pass(20 * SECOND);
  assert.deepEqual([row(id).lookup.step, row(id).lookup.problem], ['problem', 'MAIL_CONNECT_FAILED']);
  assert.deepEqual(notices, []);
  delete processes[id];
  claudes.update(listing());
  assert.equal(row(id).lookup, null);
});

test('a link macOS held back is offered again', async () => {
  claudes.start();
  claudes.update(listing());
  const id = await running();
  mailbox[EMAIL] = mail(5);
  answer = { result: 'denied' };
  await claudes.checkMail(id);
  await claudes.useMail(id, 'claude');
  assert.deepEqual([row(id).lookup.step, row(id).lookup.problem], ['problem', 'NOT_ALLOWED']);
  answer = { result: 'sent' };
  await claudes.checkMail(id);
  await claudes.useMail(id, 'claude');
  assert.equal(row(id).lookup.step, 'sent');
});

test('of one that waits and one looked for on the same address, the later one gets the mail', async () => {
  claudes.start();
  claudes.update(listing());
  const held = await running('Held');
  const { id: waits } = await add('Waits', EMAIL, WHERE);
  await pass(5 * SECOND);
  await goTo(held);
  await pass(5 * SECOND);
  claudes.checkMail(held);
  await settle();
  mailbox[EMAIL] = mail(5, now() + SECOND);
  await pass(20 * SECOND);
  assert.deepEqual([row(held).lookup.step, sent], ['link', []]);
  claudes.stopMail(held);
  mailbox[EMAIL] = { mail: null, uidNext: 6 };
  claudes.checkMail(held);
  await settle();
  await pass(SECOND);
  await goTo(waits);
  mailbox[EMAIL] = mail(6, now() + SECOND);
  await pass(20 * SECOND);
  assert.deepEqual(sent.map(([to]) => to), [waits]);
  assert.equal(row(held).lookup.step, 'looking');
});
