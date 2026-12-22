'use strict';

const net = require('net');
const tls = require('tls');

// Works out how to reach the server a mail address is read from, so a person
// types the address and the password and little else.

// Services whose IMAP server is known. All of them take TLS on 993.
const KNOWN = {
  'gmail.com': 'imap.gmail.com',
  'naver.com': 'imap.naver.com',
  'icloud.com': 'imap.mail.me.com',
  'me.com': 'imap.mail.me.com',
  'daum.net': 'imap.daum.net',
  'hanmail.net': 'imap.daum.net',
  'yahoo.com': 'imap.mail.yahoo.com',
};

const PORTS = { tls: 993, plain: 143 };

// The certificate problems a TLS connection can end with.
const CERTIFICATE = /CERT|SELF_SIGNED|UNABLE_TO_VERIFY|UNABLE_TO_GET_ISSUER/;

const domainOf = (user) => String(user || '').split('@')[1]?.trim().toLowerCase() || '';

// { server, port, security } for an address, from another account on the same
// domain or from the services above, or null.
function suggest(user, accounts) {
  const domain = domainOf(user);
  if (!domain) return null;
  const same = accounts.find((account) => domainOf(account.user) === domain);
  if (same) return { server: same.server, port: same.port, security: same.security };
  return Object.hasOwn(KNOWN, domain) ? { server: KNOWN[domain], port: PORTS.tls, security: 'tls' } : null;
}

// Runs `talk` on a socket and resolves with what it calls back with, or with
// null when the connection fails or takes too long.
function converse(socket, timeout, talk) {
  return new Promise((resolve) => {
    const finish = (answer) => {
      socket.destroy();
      resolve(answer);
    };
    socket.setTimeout(timeout, () => finish(null));
    socket.on('error', (err) => finish(CERTIFICATE.test(err.code) ? 'certificate' : null));
    socket.on('close', () => finish(null));
    talk(finish);
  });
}

function tryTls(host, port, timeout) {
  const socket = tls.connect({ host, port, servername: net.isIP(host) ? undefined : host });
  return converse(socket, timeout, (finish) => socket.once('secureConnect', () => finish('tls')));
}

function tryPlain(host, port, timeout) {
  const socket = net.connect({ host, port });
  let heard = '';
  let asked = false;
  return converse(socket, timeout, (finish) =>
    socket.on('data', (chunk) => {
      heard += chunk.toString('latin1');
      if (!asked && /^\* (?:OK|PREAUTH)\b.*\r?\n/i.test(heard)) {
        asked = true;
        socket.write('a CAPABILITY\r\n');
      }
      if (/^a (?:OK|NO|BAD)\b/im.test(heard)) finish(/^\* CAPABILITY\b.*\bSTARTTLS\b/im.test(heard) ? 'starttls' : 'none');
    })
  );
}

// How a server takes connections, found by connecting to it. No account or
// password is involved. A server whose certificate is not trusted is reported
// rather than reached another way.
async function probe(host, { timeout = 6000, ports = PORTS } = {}) {
  const [secure, plain] = await Promise.all([tryTls(host, ports.tls, timeout), tryPlain(host, ports.plain, timeout)]);
  if (secure === 'certificate') return { ok: false, code: 'CERTIFICATE' };
  if (secure) return { ok: true, security: 'tls', port: ports.tls };
  if (plain) return { ok: true, security: plain, port: ports.plain };
  return { ok: false, code: 'MAIL_CONNECT_FAILED' };
}

module.exports = { suggest, probe, CERTIFICATE };
