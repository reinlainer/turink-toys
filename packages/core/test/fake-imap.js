'use strict';

const assert = require('node:assert');
const net = require('net');
const iconv = require('iconv-lite');

const client = require('../src/tasks/mail/client');

// A small IMAP server for the mail tests. It records every command it
// receives, which is what shows a mailbox is never changed.

const UIDVALIDITY = '1700000000';
const CRLF = '\r\n';
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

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

function dayOf(imapDate) {
  const m = /^(\d{1,2})-(\w{3})-(\d{4})/.exec(imapDate);
  return Date.UTC(+m[3], MONTHS.indexOf(m[2]), +m[1]);
}

// Just enough IMAP4rev1 for the client: no TLS, no STARTTLS, LOGIN only. A
// FETCH answers with the items it asked for: the size alone, the headers, or
// the whole message. A message marked `seen` is left out of an UNSEEN search.
function fakeServer({ messages, uidValidity = UIDVALIDITY }) {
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
        socket.write(`* ${messages.length} EXISTS${CRLF}* 0 RECENT${CRLF}* FLAGS (\\Seen)${CRLF}`);
        socket.write(`* OK [UIDVALIDITY ${uidValidity}] ok${CRLF}* OK [UIDNEXT ${messages[messages.length - 1].uid + 1}] ok${CRLF}`);
        return ok(verb === 'EXAMINE' ? '[READ-ONLY] examined' : '[READ-WRITE] selected');
      case 'UID SEARCH': {
        let found = [];
        const range = /UID (\d+):\*/i.exec(text);
        const since = /SINCE (\S+)/i.exec(text);
        if (range) {
          found = messages.filter((m) => m.uid >= +range[1]).map((m) => m.uid);
          // "n:*" always includes the highest UID, as a real server does.
          if (found.length === 0) found = [messages[messages.length - 1].uid];
        } else if (since) {
          found = messages.filter((m) => dayOf(m.internal) >= dayOf(since[1].replace(/"/g, ''))).map((m) => m.uid);
        }
        if (/\bUNSEEN\b/i.test(text)) found = found.filter((uid) => !messages.find((m) => m.uid === uid).seen);
        socket.write(`* SEARCH${found.map((u) => ' ' + u).join('')}${CRLF}`);
        return ok();
      }
      case 'UID FETCH': {
        const set = rest[2].split(',').flatMap((part) => {
          const [a, b] = part.split(':').map(Number);
          return b ? messages.filter((m) => m.uid >= a && m.uid <= b).map((m) => m.uid) : [a];
        });
        const wantsBody = /BODY(\.PEEK)?\[\]/i.test(text);
        const wantsSize = /RFC822\.SIZE/i.test(text);
        const wantsHeaders = /BODY\.PEEK\[HEADER\.FIELDS \(([^)]*)\)\]/i.exec(text);
        for (const uid of set) {
          const m = messages.find((x) => x.uid === uid);
          if (!m) continue;
          const bytes = Buffer.from(m.source, 'utf8');
          const size = m.reportedSize ?? bytes.length;
          const head = `* ${uid} FETCH (UID ${uid} INTERNALDATE "${m.internal}"${wantsSize ? ` RFC822.SIZE ${size}` : ''}`;
          if (wantsHeaders) {
            const fields = Buffer.from(`${m.source.split(CRLF + CRLF)[0]}${CRLF}${CRLF}`, 'utf8');
            socket.write(`${head} BODY[HEADER.FIELDS (${wantsHeaders[1]})] {${fields.length}}${CRLF}`);
            socket.write(fields);
            socket.write(`)${CRLF}`);
          } else if (wantsBody) {
            socket.write(`${head} BODY[] {${bytes.length}}${CRLF}`);
            socket.write(bytes);
            socket.write(`)${CRLF}`);
          } else {
            socket.write(`${head})${CRLF}`);
          }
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

function account(port) {
  return { server: '127.0.0.1', port, user: 'me', password: 'secret' };
}

async function withServer(options, fn) {
  const server = await fakeServer(options);
  const imap = await client.open(account(server.port), { timeout: 5000 });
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
    // BODY[...] and RFC822 / RFC822.TEXT set \Seen; BODY.PEEK[...], RFC822.SIZE
    // and RFC822.HEADER do not.
    assert.ok(!/(^|[^.])BODY\[/i.test(fetch.replace(/BODY\.PEEK\[/gi, '')), `fetch would set \\Seen: ${fetch}`);
    assert.ok(!/RFC822(\.TEXT)?(?![.\w])/i.test(fetch), `fetch would set \\Seen: ${fetch}`);
  }
}

module.exports = { UIDVALIDITY, CRLF, b64, qp, message, fakeServer, account, withServer, assertReadOnly };
