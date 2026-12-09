'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const iconv = require('iconv-lite');

const core = require('../src/index');
const keychain = require('../src/tasks/mail/keychain');
const client = require('../src/tasks/mail/client');
const save = require('../src/tasks/mail/save');
const { tempDir } = require('./temp');
const { CRLF, b64, qp, message, fakeServer, account, assertReadOnly } = require('./fake-imap');

// Nothing here touches the real keychain or a real mail server.

const PDF = Buffer.from('%PDF-1.4\n한글 내용\n%%EOF\n', 'utf8');
const XLS = Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0x00, 0xff, 0x10]);
const MINUTES = '회의록: 다음 주 화요일';
const BIG = Buffer.alloc(2 * 1024 * 1024, 0x41);

function base64Lines(buffer) {
  return buffer.toString('base64').replace(/.{76}/g, `$&${CRLF}`);
}

const MESSAGES = [
  {
    uid: 10,
    internal: '10-Nov-2026 08:00:00 +0900',
    source: message(
      ['From: travel@example.test', 'To: me@example.test', 'Subject: files', 'MIME-Version: 1.0', 'Content-Type: multipart/mixed; boundary="b1"'],
      [
        '--b1',
        'Content-Type: text/plain; charset=utf-8',
        'Content-Transfer-Encoding: base64',
        '',
        b64('본문입니다.'),
        '--b1',
        'Content-Type: application/pdf',
        "Content-Disposition: attachment; filename*=UTF-8''%EC%B6%9C%EC%9E%A5%EA%B3%84%ED%9A%8D.pdf",
        'Content-Transfer-Encoding: base64',
        '',
        base64Lines(PDF),
        '--b1',
        `Content-Type: application/vnd.ms-excel; name="=?EUC-KR?B?${b64('결과보고.xls', 'euc-kr')}?="`,
        'Content-Disposition: attachment',
        'Content-Transfer-Encoding: base64',
        '',
        base64Lines(XLS),
        '--b1',
        'Content-Type: text/plain; charset=euc-kr',
        `Content-Disposition: attachment; filename="=?EUC-KR?Q?${qp('회의록.txt', 'euc-kr')}?="`,
        'Content-Transfer-Encoding: quoted-printable',
        '',
        qp(MINUTES, 'euc-kr'),
        '--b1',
        'Content-Type: application/pdf',
        'Content-Disposition: attachment; filename="../../.hidden:name.pdf"',
        'Content-Transfer-Encoding: base64',
        '',
        base64Lines(PDF),
        '--b1',
        'Content-Type: application/pdf',
        'Content-Disposition: attachment; filename="same.pdf"',
        'Content-Transfer-Encoding: base64',
        '',
        base64Lines(PDF),
        '--b1',
        'Content-Type: application/pdf',
        'Content-Disposition: attachment; filename="same.pdf"',
        'Content-Transfer-Encoding: base64',
        '',
        base64Lines(XLS),
        '--b1--',
      ].join(CRLF)
    ),
  },
  {
    uid: 11,
    internal: '11-Nov-2026 08:00:00 +0900',
    source: message(
      ['From: a@example.test', 'Subject: big', 'MIME-Version: 1.0', 'Content-Type: multipart/mixed; boundary="b2"'],
      ['--b2', 'Content-Type: application/octet-stream', 'Content-Disposition: attachment; filename="big.bin"', 'Content-Transfer-Encoding: base64', '', base64Lines(BIG), '--b2--'].join(CRLF)
    ),
  },
  {
    uid: 12,
    internal: '12-Nov-2026 08:00:00 +0900',
    // The server reports a size far above what it holds, to show the size is
    // checked before the message is downloaded.
    reportedSize: 500 * 1024 * 1024,
    source: message(['From: a@example.test', 'Subject: huge', 'Content-Type: text/plain'], 'x'),
  },
];

async function withMail(fn) {
  const server = await fakeServer({ messages: MESSAGES });
  const read = keychain.read;
  keychain.read = () => account(server.port);
  try {
    return await fn(server);
  } finally {
    keychain.read = read;
    server.close();
  }
}

function run(input) {
  return core.execute.runTask('mail.attachment', input, { source: 'mcp', ephemeral: true });
}

test('attachments named in UTF-8 and EUC-KR, in base64 and quoted-printable, are saved byte for byte', async () => {
  const out = tempDir('mail-attachment-');
  await withMail(async (server) => {
    const pdf = await run({ uid: 10, name: '출장계획.pdf', output: out });
    assert.equal(pdf.status, 'ok');
    assert.equal(pdf.result.name, '출장계획.pdf');
    assert.equal(pdf.result.index, 1);
    assert.equal(pdf.result.path, path.join(out, '출장계획.pdf'));
    assert.deepEqual(fs.readFileSync(pdf.result.path), PDF);
    assert.equal(pdf.result.size, PDF.length);
    assert.equal(pdf.result.sha256, require('crypto').createHash('sha256').update(PDF).digest('hex'));
    assert.equal(fs.statSync(pdf.result.path).mode & 0o777, 0o600);

    const xls = await run({ uid: 10, name: '결과보고.xls', output: out });
    assert.equal(xls.result.index, 2);
    assert.deepEqual(fs.readFileSync(xls.result.path), XLS);

    const minutes = await run({ uid: 10, index: 3, output: out });
    assert.equal(minutes.result.name, '회의록.txt');
    assert.deepEqual(fs.readFileSync(minutes.result.path), iconv.encode(MINUTES, 'euc-kr'), 'the file keeps the bytes the sender attached');

    // A name typed in decomposed form, as macOS sometimes hands it over, still matches.
    const nfd = await run({ uid: 10, name: '출장계획.pdf'.normalize('NFD'), output: out });
    assert.equal(nfd.result.index, 1);

    assertReadOnly(server.commands);
    const bodies = server.commands.filter((c) => /^UID FETCH/i.test(c) && /BODY/i.test(c));
    assert.ok(bodies.length > 0 && bodies.every((c) => /BODY\.PEEK\[\]/i.test(c)));
  });
});

test('the numbering matches the attachments list mail.fetch returns', async () => {
  const parsed = await client.parseMessage(MESSAGES[0].source);
  const server = await fakeServer({ messages: MESSAGES });
  const imap = await client.open(account(server.port), { timeout: 5000 });
  try {
    const whole = await client.readMessage(imap, { mailbox: 'INBOX', uid: 10, maxMessageBytes: 1e9 });
    assert.deepEqual(
      whole.attachments.map(({ index, name, type, size }) => ({ index, name, type, size })),
      parsed.attachments.map(({ index, name, type, size }) => ({ index, name, type, size }))
    );
  } finally {
    await imap.logout().catch(() => {});
    server.close();
  }
});

test('a taken name gets a number and nothing is overwritten', async () => {
  const out = tempDir('mail-attachment-');
  fs.writeFileSync(path.join(out, '출장계획.pdf'), 'keep me');
  await withMail(async () => {
    const first = await run({ uid: 10, index: 1, output: out });
    const second = await run({ uid: 10, index: 1, output: out });
    assert.equal(first.result.savedAs, '출장계획-2.pdf');
    assert.equal(second.result.savedAs, '출장계획-3.pdf');
    assert.equal(fs.readFileSync(path.join(out, '출장계획.pdf'), 'utf8'), 'keep me');
  });
});

test('a name cannot leave the folder, hide the file or carry control characters', async () => {
  const out = tempDir('mail-attachment-');
  await withMail(async () => {
    const saved = await run({ uid: 10, index: 4, output: out });
    assert.equal(saved.result.name, '../../.hidden:name.pdf');
    assert.equal(saved.result.savedAs, 'hidden_name.pdf');
    assert.equal(path.dirname(saved.result.path), out);
  });
  assert.equal(save.safeName('a\\b\u0007c.pdf', 1), 'b_c.pdf');
  assert.equal(save.safeName('..', 3), 'attachment-3');
  assert.equal(save.safeName(null, 2), 'attachment-2');
  const long = save.safeName(`${'가'.repeat(120)}.pdf`, 1);
  assert.ok(Buffer.byteLength(long) <= 255);
  assert.ok(long.endsWith('.pdf'));
});

test('two attachments with one name ask for the index, and a missing one lists what is there', async () => {
  const out = tempDir('mail-attachment-');
  await withMail(async () => {
    await assert.rejects(run({ uid: 10, name: 'same.pdf', output: out }), (err) => {
      assert.equal(err.code, 'MAIL_ATTACHMENT_AMBIGUOUS');
      assert.deepEqual(err.details.attachments.map((a) => a.index), [5, 6]);
      return true;
    });
    const sixth = await run({ uid: 10, index: 6, output: out });
    assert.deepEqual(fs.readFileSync(sixth.result.path), XLS);

    await assert.rejects(run({ uid: 10, name: 'nothing.pdf', output: out }), (err) => {
      assert.equal(err.code, 'MAIL_ATTACHMENT_MISSING');
      assert.equal(err.details.attachments.length, 6);
      return true;
    });
    await assert.rejects(run({ uid: 10, index: 7, output: out }), (err) => err.code === 'MAIL_ATTACHMENT_MISSING');
    await assert.rejects(run({ uid: 99, index: 1, output: out }), (err) => err.code === 'MAIL_MESSAGE_MISSING');
    await assert.rejects(run({ uid: 10, output: out }), (err) => err.code === 'INVALID_INPUT');
    await assert.rejects(run({ uid: 10, index: 1, name: 'same.pdf', output: out }), (err) => err.code === 'INVALID_INPUT');
  });
});

test('the size limit refuses a large attachment, and a large message before it is downloaded', async () => {
  const out = tempDir('mail-attachment-');
  await withMail(async (server) => {
    await assert.rejects(run({ uid: 11, index: 1, output: out, maxMb: 1 }), (err) => {
      assert.equal(err.code, 'MAIL_ATTACHMENT_TOO_LARGE');
      assert.equal(err.details.attachmentBytes, BIG.length);
      return true;
    });
    assert.deepEqual(fs.readdirSync(out), [], 'nothing is written when the limit is passed');
    const fits = await run({ uid: 11, index: 1, output: out, maxMb: 3 });
    assert.equal(fits.result.size, BIG.length);

    const before = server.commands.length;
    await assert.rejects(run({ uid: 12, index: 1, output: out }), (err) => {
      assert.equal(err.code, 'MAIL_ATTACHMENT_TOO_LARGE');
      assert.equal(err.details.messageBytes, 500 * 1024 * 1024);
      return true;
    });
    const fetched = server.commands.slice(before).filter((c) => /^UID FETCH 12\b/i.test(c));
    assert.ok(fetched.length > 0 && fetched.every((c) => !/BODY/i.test(c)), 'the message body was not requested');

    await assert.rejects(run({ uid: 11, index: 1, output: out, maxMb: 51 }), (err) => err.code === 'INVALID_INPUT');
    assertReadOnly(server.commands);
  });
});

test('files go to the temporary folder by default and never outside the home or temporary folders', async () => {
  await withMail(async () => {
    const saved = await run({ uid: 10, index: 2 });
    try {
      assert.equal(path.dirname(saved.result.path), fs.realpathSync(save.defaultFolder()));
      assert.equal(fs.statSync(path.dirname(saved.result.path)).mode & 0o777, 0o700);
    } finally {
      fs.rmSync(saved.result.path, { force: true });
    }

    await assert.rejects(run({ uid: 10, index: 1, output: '/usr/local/turink-test' }), (err) => err.code === 'OUTSIDE_HOME');
    const linked = tempDir('mail-attachment-');
    fs.symlinkSync('/usr', path.join(linked, 'elsewhere'));
    await assert.rejects(run({ uid: 10, index: 1, output: path.join(linked, 'elsewhere', 'x') }), (err) => err.code === 'OUTSIDE_HOME');
    const file = path.join(linked, 'a-file');
    fs.writeFileSync(file, '');
    await assert.rejects(run({ uid: 10, index: 1, output: file }), (err) => err.code === 'INVALID_INPUT');
  });
  assert.ok(save.defaultFolder().startsWith(os.tmpdir()));
});

test('mail.attachment is offered over MCP and never journalled', () => {
  const task = core.registry.get('mail.attachment');
  assert.equal(task.mcp, true);
  assert.equal(task.private, true);
  assert.equal(task.risk, 'create');
});
