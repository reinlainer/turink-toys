'use strict';

const test = require('node:test');
const assert = require('node:assert');
const net = require('net');
const { simpleParser } = require('mailparser');

const core = require('../src/index');
const keychain = require('../src/tasks/mail/keychain');
const smtp = require('../src/tasks/mail/smtp');

// Nothing here touches the real keychain or a real mail server. Sending is
// checked against a small SMTP server and the Sent copy against a small IMAP
// server, both of which record what they receive.

const CRLF = '\r\n';

function fakeSmtp() {
  const seen = { auth: [], from: null, to: [], data: null };
  const server = net.createServer((socket) => {
    socket.write('220 fake ESMTP' + CRLF);
    let buffer = '';
    let mode = 'command';
    let login = [];
    socket.on('data', (chunk) => {
      buffer += chunk.toString('utf8');
      if (mode === 'data') {
        const end = buffer.indexOf(`${CRLF}.${CRLF}`);
        if (end === -1) return;
        seen.data = buffer.slice(0, end + 2).replace(/^\.\./gm, '.');
        buffer = buffer.slice(end + 5);
        mode = 'command';
        socket.write('250 queued' + CRLF);
      }
      let index;
      while (mode !== 'data' && (index = buffer.indexOf(CRLF)) !== -1) {
        const line = buffer.slice(0, index);
        buffer = buffer.slice(index + 2);
        respond(socket, line);
      }
    });
    socket.on('error', () => {});

    function credentials(user, password) {
      seen.auth.push(user);
      socket.write(password === 'wrong' ? '535 bad credentials' + CRLF : '235 ok' + CRLF);
    }

    function respond(socket, line) {
      if (mode === 'login') {
        login.push(Buffer.from(line, 'base64').toString('utf8'));
        if (login.length === 1) return socket.write('334 UGFzc3dvcmQ6' + CRLF);
        mode = 'command';
        return credentials(login[0], login[1]);
      }
      const verb = line.split(' ')[0].toUpperCase();
      if (verb === 'EHLO') return socket.write(`250-fake${CRLF}250-AUTH PLAIN LOGIN${CRLF}250 OK${CRLF}`);
      if (verb === 'HELO') return socket.write('250 fake' + CRLF);
      if (/^AUTH PLAIN /i.test(line)) {
        const [, user, password] = Buffer.from(line.slice(11), 'base64').toString('utf8').split('\0');
        return credentials(user, password);
      }
      if (/^AUTH LOGIN/i.test(line)) {
        mode = 'login';
        login = [];
        return socket.write('334 VXNlcm5hbWU6' + CRLF);
      }
      if (verb === 'MAIL') {
        seen.from = /<([^>]*)>/.exec(line)[1];
        return socket.write('250 ok' + CRLF);
      }
      if (verb === 'RCPT') {
        const to = /<([^>]*)>/.exec(line)[1];
        if (to.startsWith('nobody@')) return socket.write('550 no such user' + CRLF);
        seen.to.push(to);
        return socket.write('250 ok' + CRLF);
      }
      if (verb === 'DATA') {
        mode = 'data';
        return socket.write('354 go ahead' + CRLF);
      }
      if (verb === 'QUIT') {
        socket.write('221 bye' + CRLF);
        return socket.end();
      }
      return socket.write('250 ok' + CRLF);
    }
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve({ port: server.address().port, seen, close: () => server.close() }));
  });
}

// Just enough IMAP for the Sent copy: LOGIN, LIST and APPEND with a literal.
function fakeImap({ sent = true } = {}) {
  const appended = [];
  const server = net.createServer((socket) => {
    socket.write('* OK [CAPABILITY IMAP4rev1] fake ready' + CRLF);
    let buffer = Buffer.alloc(0);
    let pending = null;
    socket.on('data', (chunk) => {
      buffer = Buffer.concat([buffer, chunk]);
      for (;;) {
        if (pending) {
          if (buffer.length < pending.size) return;
          appended.push({ mailbox: pending.mailbox, flags: pending.flags, raw: buffer.subarray(0, pending.size).toString('utf8') });
          buffer = buffer.subarray(pending.size);
          const tag = pending.tag;
          pending = null;
          const end = buffer.indexOf(CRLF);
          if (end === -1) return;
          buffer = buffer.subarray(end + 2);
          socket.write(`${tag} OK [APPENDUID 1 1] appended${CRLF}`);
          continue;
        }
        const index = buffer.indexOf(CRLF);
        if (index === -1) return;
        const line = buffer.subarray(0, index).toString('utf8');
        buffer = buffer.subarray(index + 2);
        respond(socket, line);
      }
    });
    socket.on('error', () => {});

    function respond(socket, line) {
      const [tag, verb] = line.split(' ');
      const ok = () => socket.write(`${tag} OK done${CRLF}`);
      switch ((verb || '').toUpperCase()) {
        case 'CAPABILITY':
          socket.write('* CAPABILITY IMAP4rev1' + CRLF);
          return ok();
        case 'LIST':
        case 'LSUB':
          // An empty pattern asks only for the hierarchy delimiter.
          if (/ "" ""$/.test(line)) {
            socket.write(`* ${verb.toUpperCase()} (\\Noselect) "/" ""${CRLF}`);
            return ok();
          }
          socket.write(`* ${verb.toUpperCase()} (\\HasNoChildren) "/" INBOX${CRLF}`);
          if (sent) socket.write(`* ${verb.toUpperCase()} (\\HasNoChildren \\Sent) "/" "Sent Messages"${CRLF}`);
          return ok();
        case 'APPEND': {
          const match = /^\S+ APPEND (".*?"|\S+) \(([^)]*)\)(?: ".*?")? \{(\d+)\}$/i.exec(line);
          pending = { tag, mailbox: match[1].replace(/"/g, ''), flags: match[2], size: Number(match[3]) };
          return socket.write('+ go ahead' + CRLF);
        }
        case 'LOGOUT':
          socket.write('* BYE bye' + CRLF);
          ok();
          return socket.end();
        default:
          return ok();
      }
    }
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve({ port: server.address().port, appended, close: () => server.close() }));
  });
}

async function withServers(options, fn) {
  const [out, box] = await Promise.all([fakeSmtp(), fakeImap(options)]);
  const account = {
    server: '127.0.0.1',
    port: box.port,
    user: 'me',
    password: options.password || 'secret',
    smtp: { server: '127.0.0.1', port: out.port, from: 'me@example.test' },
  };
  try {
    return await fn(account, out, box);
  } finally {
    out.close();
    box.close();
  }
}

const MESSAGE = {
  to: ['lead@example.test'],
  cc: ['park@example.test'],
  subject: '회의 일정 확인',
  text: '화요일 10시 회의에 참석하겠습니다.\n.\n감사합니다.',
  inReplyTo: '<m2@example.test>',
};

test('a message goes out with Korean text intact and a copy lands in Sent', async () => {
  await withServers({}, async (account, out, box) => {
    const result = await smtp.send(account, MESSAGE, { timeout: 5000 });
    assert.deepEqual(result.accepted.sort(), ['lead@example.test', 'park@example.test']);
    assert.deepEqual(result.rejected, []);
    assert.equal(result.sentCopy, 'Sent Messages');

    assert.deepEqual(out.seen.auth, ['me']);
    assert.equal(out.seen.from, 'me@example.test');
    assert.deepEqual(out.seen.to.sort(), ['lead@example.test', 'park@example.test']);
    const parsed = await simpleParser(out.seen.data);
    assert.equal(parsed.subject, '회의 일정 확인');
    assert.equal(parsed.text.trim(), MESSAGE.text);
    assert.equal(parsed.inReplyTo, '<m2@example.test>');
    assert.equal(parsed.from.value[0].address, 'me@example.test');

    // The copy is exactly what went out, marked as read.
    assert.equal(box.appended.length, 1);
    assert.match(box.appended[0].flags, /\\Seen/);
    assert.equal(box.appended[0].raw.replace(/\r\n/g, '\n').trim(), out.seen.data.replace(/\r\n/g, '\n').trim());
  });
});

test('a refused login stops before anything is sent', async () => {
  await withServers({ password: 'wrong' }, async (account, out, box) => {
    await assert.rejects(smtp.send(account, MESSAGE, { timeout: 5000 }), (err) => err.code === 'MAIL_LOGIN_FAILED');
    assert.equal(out.seen.data, null);
    assert.equal(box.appended.length, 0);
  });
});

test('without a Sent mailbox the message still goes out and no copy is claimed', async () => {
  await withServers({ sent: false }, async (account, out) => {
    const result = await smtp.send(account, MESSAGE, { timeout: 5000 });
    assert.equal(result.sentCopy, null);
    assert.ok(out.seen.data);
  });
});

test('mail.send shows the message first and sends only the message that was approved', async () => {
  await withServers({}, async (account, out) => {
    const read = keychain.read;
    keychain.read = () => account;
    try {
      const input = { to: MESSAGE.to, subject: MESSAGE.subject, text: MESSAGE.text };
      let plan;
      await assert.rejects(core.execute.runTask('mail.send', input, { source: 'mcp', ephemeral: true }), (err) => {
        plan = err.payload && err.payload.plan;
        return err.code === 'NEEDS_CONFIRM';
      });
      assert.equal(out.seen.data, null, 'nothing goes out before confirmation');
      assert.equal(plan.items[0].text, MESSAGE.text);
      assert.equal(plan.items[0].from, 'me@example.test');

      // A changed body does not match the approved hash.
      await assert.rejects(
        core.execute.runTask('mail.send', { ...input, text: 'something else' }, { source: 'mcp', ephemeral: true, confirm: plan.hash }),
        (err) => err.code === 'PLAN_MISMATCH'
      );
      assert.equal(out.seen.data, null);

      const outcome = await core.execute.runTask('mail.send', input, { source: 'mcp', ephemeral: true, confirm: plan.hash });
      assert.equal(outcome.status, 'ok');
      assert.deepEqual(outcome.result.accepted, ['lead@example.test']);
      assert.ok(out.seen.data);

      await assert.rejects(
        core.execute.runTask('mail.send', { ...input, to: ['not an address'] }, { source: 'mcp', ephemeral: true }),
        (err) => err.code === 'INVALID_INPUT'
      );
    } finally {
      keychain.read = read;
    }
  });
});

test('mail.send says so when sending is not set up', async () => {
  const read = keychain.read;
  keychain.read = () => ({ server: '127.0.0.1', port: 1, user: 'me', password: 'x', smtp: null });
  try {
    await assert.rejects(
      core.execute.runTask('mail.send', { to: ['a@example.test'], subject: 's', text: 't' }, { source: 'mcp', ephemeral: true }),
      (err) => err.code === 'MAIL_SEND_NOT_CONFIGURED'
    );
  } finally {
    keychain.read = read;
  }
});
