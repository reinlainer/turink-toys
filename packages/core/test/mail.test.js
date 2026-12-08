'use strict';

const test = require('node:test');
const assert = require('node:assert');
const net = require('net');
const path = require('path');
const iconv = require('iconv-lite');

require('../src/index');
const keychain = require('../src/tasks/mail/keychain');
const cursor = require('../src/tasks/mail/cursor');
const client = require('../src/tasks/mail/client');
const { tempDir } = require('./temp');

// Nothing here touches the real keychain or a real mail server. Reading is
// checked against a small IMAP server that records every command it receives,
// which is what shows the mailbox is never changed.

const UIDVALIDITY = '1700000000';
const CRLF = '\r\n';

function b64(text, charset = 'utf-8') {
  return iconv.encode(text, charset).toString('base64');
}

function qp(text, charset) {
  return [...iconv.encode(text, charset)]
    .map((byte) => (byte >= 33 && byte <= 126 && byte !== 61 ? String.fromCharCode(byte) : `=${byte.toString(16).toUpperCase().padStart(2, '0')}`))
    .join('');
}

function message(headers, body) {
  return [...headers, '', body, ''].join(CRLF);
}

const MESSAGES = [
  {
    uid: 1,
    internal: '30-Oct-2026 09:00:00 +0900',
    source: message(
      ['From: Old <old@example.test>', 'To: me@example.test', 'Subject: before November', 'Date: Fri, 30 Oct 2026 09:00:00 +0900', 'Content-Type: text/plain; charset=utf-8'],
      'old'
    ),
  },
  {
    uid: 2,
    internal: '02-Nov-2026 10:00:00 +0900',
    source: message(
      [
        `From: =?UTF-8?B?${b64('김팀장')}?= <lead@example.test>`,
        'To: me@example.test',
        `Cc: =?UTF-8?B?${b64('박대리')}?= <park@example.test>`,
        `Subject: =?UTF-8?B?${b64('회의 일정 안내')}?=`,
        'Date: Mon, 02 Nov 2026 10:00:00 +0900',
        'Message-ID: <m2@example.test>',
        'Content-Type: text/plain; charset=UTF-8',
        'Content-Transfer-Encoding: base64',
      ],
      b64('다음 주 화요일 10시에 회의가 있습니다.')
    ),
  },
  {
    uid: 3,
    internal: '05-Nov-2026 18:30:00 +0900',
    source: message(
      [
        'From: hr@example.test',
        'To: me@example.test',
        `Subject: =?EUC-KR?B?${b64('회식 공지', 'euc-kr')}?=`,
        'Date: Thu, 05 Nov 2026 18:30:00 +0900',
        'Content-Type: text/plain; charset=euc-kr',
        'Content-Transfer-Encoding: quoted-printable',
      ],
      qp('금요일 저녁 7시 회식입니다.', 'euc-kr')
    ),
  },
  {
    uid: 4,
    internal: '10-Nov-2026 08:00:00 +0900',
    source: message(
      [
        'From: travel@example.test',
        'To: me@example.test',
        `Subject: =?EUC-KR?Q?${qp('출장 계획', 'euc-kr').replace(/=20/g, '_')}?=`,
        'Date: Tue, 10 Nov 2026 08:00:00 +0900',
        'MIME-Version: 1.0',
        'Content-Type: multipart/mixed; boundary="b1"',
      ],
      [
        '--b1',
        'Content-Type: text/html; charset=utf-8',
        'Content-Transfer-Encoding: base64',
        '',
        b64('<p>부산 <b>외근</b> 일정입니다.</p>'),
        '--b1',
        'Content-Type: application/pdf',
        "Content-Disposition: attachment; filename*=UTF-8''%EC%B6%9C%EC%9E%A5%EA%B3%84%ED%9A%8D.pdf",
        'Content-Transfer-Encoding: base64',
        '',
        Buffer.from('%PDF-1.4 test').toString('base64'),
        '--b1',
        `Content-Type: application/vnd.ms-excel; name="=?EUC-KR?B?${b64('결과보고.xls', 'euc-kr')}?="`,
        'Content-Disposition: attachment',
        'Content-Transfer-Encoding: base64',
        '',
        Buffer.from('cells').toString('base64'),
        '--b1--',
      ].join(CRLF)
    ),
  },
  {
    uid: 5,
    internal: '12-Nov-2026 12:00:00 +0900',
    source: message(['From: someone@example.test', 'To: me@example.test', 'Date: Thu, 12 Nov 2026 12:00:00 +0900'], 'no subject here'),
  },
];

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function dayOf(imapDate) {
  const m = /^(\d{1,2})-(\w{3})-(\d{4})/.exec(imapDate);
  return Date.UTC(+m[3], MONTHS.indexOf(m[2]), +m[1]);
}

// Just enough IMAP4rev1 for the client: no TLS, no STARTTLS, LOGIN only.
function fakeServer({ uidValidity = UIDVALIDITY } = {}) {
  const commands = [];
  const server = net.createServer((socket) => {
    socket.write('* OK [CAPABILITY IMAP4rev1] fake ready' + CRLF);
    let buffer = '';
    socket.on('data', (chunk) => {
      buffer += chunk.toString('utf8');
      let index;
      while ((index = buffer.indexOf(CRLF)) !== -1) {
        const line = buffer.slice(0, index);
        buffer = buffer.slice(index + 2);
        respond(socket, line);
      }
    });
    socket.on('error', () => {});
  });

  function respond(socket, line) {
    const [tag, ...rest] = line.split(' ');
    const text = rest.join(' ');
    const verb = (rest[0] === 'UID' ? `UID ${rest[1]}` : rest[0] || '').toUpperCase();
    commands.push(verb === 'LOGIN' ? 'LOGIN' : text);
    const ok = (what = 'done') => socket.write(`${tag} OK ${what}${CRLF}`);

    switch (verb) {
      case 'CAPABILITY':
        socket.write('* CAPABILITY IMAP4rev1' + CRLF);
        return ok();
      case 'LOGIN':
        return rest[2] === '"wrong"' || rest[2] === 'wrong' ? socket.write(`${tag} NO [AUTHENTICATIONFAILED] bad${CRLF}`) : ok();
      case 'EXAMINE':
      case 'SELECT':
        socket.write(`* ${MESSAGES.length} EXISTS${CRLF}* 0 RECENT${CRLF}* FLAGS (\\Seen)${CRLF}`);
        socket.write(`* OK [UIDVALIDITY ${uidValidity}] ok${CRLF}* OK [UIDNEXT ${MESSAGES.length + 1}] ok${CRLF}`);
        return ok(verb === 'EXAMINE' ? '[READ-ONLY] examined' : '[READ-WRITE] selected');
      case 'UID SEARCH': {
        let found = [];
        const range = /UID (\d+):\*/i.exec(text);
        const since = /SINCE (\S+)/i.exec(text);
        if (range) {
          found = MESSAGES.filter((m) => m.uid >= +range[1]).map((m) => m.uid);
          // "n:*" always includes the highest UID, as a real server does.
          if (found.length === 0) found = [MESSAGES[MESSAGES.length - 1].uid];
        } else if (since) {
          found = MESSAGES.filter((m) => dayOf(m.internal) >= dayOf(since[1].replace(/"/g, ''))).map((m) => m.uid);
        }
        socket.write(`* SEARCH${found.map((u) => ' ' + u).join('')}${CRLF}`);
        return ok();
      }
      case 'UID FETCH': {
        const set = rest[2].split(',').flatMap((part) => {
          const [a, b] = part.split(':').map(Number);
          return b ? MESSAGES.filter((m) => m.uid >= a && m.uid <= b).map((m) => m.uid) : [a];
        });
        for (const uid of set) {
          const m = MESSAGES.find((x) => x.uid === uid);
          if (!m) continue;
          const bytes = Buffer.from(m.source, 'utf8');
          socket.write(`* ${uid} FETCH (UID ${uid} INTERNALDATE "${m.internal}" BODY[] {${bytes.length}}${CRLF}`);
          socket.write(bytes);
          socket.write(`)${CRLF}`);
        }
        return ok();
      }
      case 'LOGOUT':
        socket.write('* BYE bye' + CRLF);
        ok();
        return socket.end();
      default:
        return ok();
    }
  }

  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve({ port: server.address().port, commands, close: () => server.close() }));
  });
}

async function withServer(options, fn) {
  const server = await fakeServer(options);
  const imap = await client.open({ server: '127.0.0.1', port: server.port, user: 'me', password: 'secret' }, { timeout: 5000 });
  try {
    return await fn(imap, server);
  } finally {
    await imap.logout().catch(() => {});
    server.close();
  }
}

// Commands that would change a mailbox or a message.
const CHANGING = /^(SELECT|STORE|UID STORE|EXPUNGE|UID EXPUNGE|COPY|UID COPY|MOVE|UID MOVE|APPEND|DELETE|RENAME|CREATE|SUBSCRIBE)\b/i;

function assertReadOnly(commands) {
  for (const command of commands) assert.ok(!CHANGING.test(command), `changing command sent: ${command}`);
  assert.ok(commands.some((c) => /^EXAMINE /i.test(c)), 'mailbox was not opened with EXAMINE');
  for (const fetch of commands.filter((c) => /^UID FETCH/i.test(c))) {
    assert.ok(/BODY\.PEEK\[/i.test(fetch), `fetch without PEEK: ${fetch}`);
    assert.ok(!/(^|[^.])BODY\[/i.test(fetch.replace(/BODY\.PEEK\[/gi, '')), `fetch would set \\Seen: ${fetch}`);
  }
}

test('the first read starts at the given date, oldest first, and decodes Korean text', async () => {
  await withServer({}, async (imap, server) => {
    const batch = await client.readBatch(imap, { mailbox: 'INBOX', point: null, since: new Date(Date.UTC(2026, 10, 1)), limit: 3 });
    assert.equal(batch.start, 'date');
    assert.equal(batch.uidValidity, UIDVALIDITY);
    assert.deepEqual(batch.messages.map((m) => m.uid), [2, 3, 4]);
    assert.equal(batch.remaining, 1);

    const [utf8, euckr, mixed] = batch.messages;
    assert.equal(utf8.subject, '회의 일정 안내');
    assert.equal(utf8.text.trim(), '다음 주 화요일 10시에 회의가 있습니다.');
    assert.deepEqual(utf8.from, [{ name: '김팀장', address: 'lead@example.test' }]);
    assert.deepEqual(utf8.cc, [{ name: '박대리', address: 'park@example.test' }]);
    assert.equal(utf8.messageId, '<m2@example.test>');
    assert.equal(utf8.date, '2026-11-02T01:00:00.000Z');

    assert.equal(euckr.subject, '회식 공지');
    assert.equal(euckr.text.trim(), '금요일 저녁 7시 회식입니다.');

    assert.equal(mixed.subject, '출장 계획');
    assert.match(mixed.text, /부산\s+외근\s+일정입니다\./, 'an HTML-only body is turned into plain text');
    assert.deepEqual(
      mixed.attachments.map((a) => [a.name, a.type]),
      [
        ['출장계획.pdf', 'application/pdf'],
        ['결과보고.xls', 'application/vnd.ms-excel'],
      ]
    );
    assert.ok(mixed.attachments.every((a) => a.size > 0));
    assertReadOnly(server.commands);
  });
});

test('reading continues after the recorded point and a missing subject stays empty', async () => {
  await withServer({}, async (imap, server) => {
    const batch = await client.readBatch(imap, {
      mailbox: 'INBOX',
      point: { uidValidity: UIDVALIDITY, uid: 4, date: '2026-11-09T23:00:00.000Z' },
      since: null,
      limit: 20,
    });
    assert.equal(batch.start, 'point');
    assert.deepEqual(batch.messages.map((m) => m.uid), [5]);
    assert.equal(batch.messages[0].subject, null);
    assert.equal(batch.remaining, 0);

    const none = await client.readBatch(imap, {
      mailbox: 'INBOX',
      point: { uidValidity: UIDVALIDITY, uid: 5, date: '2026-11-12T03:00:00.000Z' },
      since: null,
      limit: 20,
    });
    assert.deepEqual(none.messages, [], 'the highest UID a "n:*" search returns is not read twice');
    assert.equal(none.last, null);
    assertReadOnly(server.commands);
  });
});

test('a renumbered mailbox resumes from the recorded date without repeating messages', async () => {
  await withServer({ uidValidity: '1800000000' }, async (imap) => {
    const batch = await client.readBatch(imap, {
      mailbox: 'INBOX',
      point: { uidValidity: UIDVALIDITY, uid: 3, date: '2026-11-05T09:30:00.000Z' },
      since: null,
      limit: 20,
    });
    assert.equal(batch.start, 'renumbered');
    assert.equal(batch.uidValidity, '1800000000');
    assert.deepEqual(batch.messages.map((m) => m.uid), [4, 5]);
  });
});

test('a refused password is reported as a login failure', async () => {
  const server = await fakeServer();
  try {
    await assert.rejects(
      client.open({ server: '127.0.0.1', port: server.port, user: 'me', password: 'wrong' }, { timeout: 5000 }),
      (err) => err.code === 'MAIL_LOGIN_FAILED'
    );
  } finally {
    server.close();
  }
});

test('a long body is cut and marked as cut', async () => {
  const long = 'ㄱ'.repeat(client.TEXT_LIMIT + 10);
  const parsed = await client.parseMessage(message(['Subject: long', 'Content-Type: text/plain; charset=utf-8'], long));
  assert.equal(parsed.truncated, true);
  assert.equal(parsed.text.length, client.TEXT_LIMIT);
});

test('the reading point is kept per mailbox and replaced by the next commit', () => {
  const file = path.join(tempDir('mail-cursor-'), 'mail.json');
  assert.equal(cursor.get('INBOX', file), null);
  const first = cursor.set('INBOX', { uidValidity: UIDVALIDITY, uid: 4, date: '2026-11-10T00:00:00.000Z' }, file);
  assert.equal(first.previous, null);
  const second = cursor.set('INBOX', { uidValidity: UIDVALIDITY, uid: 5, date: '2026-11-12T03:00:00.000Z' }, file);
  assert.equal(second.previous.uid, 4);
  assert.equal(cursor.get('INBOX', file).uid, 5);
  assert.deepEqual(cursor.all(file).map((p) => [p.mailbox, p.uid]), [['INBOX', 5]]);
});

test('the keychain item is read back from what security prints', () => {
  const plain = [
    'keychain: "/Users/x/Library/Keychains/login.keychain-db"',
    'attributes:',
    '    "acct"<blob>="me@example.test"',
    '    "icmt"<blob>="mail.example.test:143"',
    '    "svce"<blob>="turink-toys.mail"',
  ].join('\n');
  assert.deepEqual(keychain.parseItem(plain), { user: 'me@example.test', server: 'mail.example.test', port: 143, smtp: null });

  const hex = `    "acct"<blob>=0x${Buffer.from('홍길동').toString('hex').toUpperCase()}  "\\355\\231\\215"\n    "icmt"<blob>="10.0.0.5:143"`;
  assert.deepEqual(keychain.parseItem(hex), { user: '홍길동', server: '10.0.0.5', port: 143, smtp: null });

  const sending = '    "acct"<blob>="me"\n    "icmt"<blob>="10.0.0.5:143 smtp=10.0.0.5:25 from=me@example.test"';
  assert.deepEqual(keychain.parseItem(sending), { user: 'me', server: '10.0.0.5', port: 143, smtp: { server: '10.0.0.5', port: 25, from: 'me@example.test' } });
  assert.equal(keychain.comment({ server: '10.0.0.5', port: 143, smtp: { server: '10.0.0.5', port: 25, from: 'me@example.test' } }), '10.0.0.5:143 smtp=10.0.0.5:25 from=me@example.test');

  assert.equal(keychain.parseItem('    "acct"<blob>="me"\n    "icmt"<blob>="host; rm -rf /:143"'), null);
  assert.equal(keychain.parseItem('    "acct"<blob>="me"\n    "icmt"<blob>=<NULL>'), null);
});

test('only plain host names, ports, accounts and ASCII passwords are accepted', () => {
  for (const good of ['mail.example.test', '10.0.0.5', 'mx1']) assert.ok(keychain.isHost(good), good);
  for (const bad of ['', '-bad', 'a b', 'host;rm', 'host:143', 'mail.example.test.']) assert.ok(!keychain.isHost(bad), bad);
  assert.ok(keychain.isPort('143'));
  for (const bad of ['0', '65536', '14 3', 'abc', '']) assert.ok(!keychain.isPort(bad), bad);
  assert.ok(keychain.isUser('me@example.test'));
  for (const bad of ['', 'a\nb', 'tab\there']) assert.ok(!keychain.isUser(bad), JSON.stringify(bad));
  // The keychain tool prints a non-ASCII secret back as hex, so such a
  // password would not survive the round trip and is refused up front.
  for (const good of ['secret', 'p"w \\x$;\'', '~!@#%^&*()']) assert.ok(keychain.isPassword(good), good);
  for (const bad of ['', '한글암호', 'line\nbreak']) assert.ok(!keychain.isPassword(bad), JSON.stringify(bad));
});

test('a task that returns personal content is never journalled', async () => {
  const { journal, execute, registry } = require('../src/index');
  const fetchTask = registry.get('mail.fetch');
  assert.equal(fetchTask.private, true);
  const { defineTask } = require('../src/kernel/manifest');
  registry.register(
    defineTask({
      id: 'testmail.private-read',
      title: 'private read',
      summary: 'test',
      whenToUse: 'test',
      risk: 'read',
      cost: 'instant',
      private: true,
      input: { type: 'object', properties: {} },
      async execute() {
        return { secret: 'body text' };
      },
    })
  );
  const outcome = await execute.runTask('testmail.private-read', {}, { source: 'cli' });
  assert.equal(outcome.result.secret, 'body text');
  assert.equal(journal.read(outcome.runId), null);
});

test('check names the first field that cannot be stored, as the window names it', () => {
  const good = { server: 'mail.example.test', port: '143', user: 'me', password: 'pw', smtp: null };
  assert.strictEqual(keychain.check(good), null);
  assert.deepStrictEqual(keychain.check({ ...good, port: '0' }), { field: 'port', code: 'BAD_PORT' });
  const smtp = { server: 'smtp.example.test', port: 25, from: 'me@example.test' };
  assert.strictEqual(keychain.check({ ...good, smtp }), null);
  assert.deepStrictEqual(keychain.check({ ...good, smtp: { ...smtp, from: 'nobody' } }), { field: 'from', code: 'BAD_FROM' });
  assert.throws(() => keychain.save({ ...good, server: 'bad host' }), /server/);
});
