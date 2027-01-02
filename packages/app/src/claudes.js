'use strict';

const crypto = require('crypto');
const fs = require('fs');

// Watches the Claudes from the app itself, so it works with the window closed,
// and signs one in when its sign-in mail arrives.
//
// A Claude can be given a mail address. While it runs with nobody signed in and
// was in front within the last ten minutes, the mailbox of that address is
// looked at every ten seconds, and never otherwise. A sign-in link found there
// is sent once, to the Claude that waits on that address and was in front last,
// and only when the mail arrived after that Claude began waiting. Which Claude
// that is, and whether it still waits, is worked out right before sending.
//
// What is wrong with a mailbox belongs to the account, not to a Claude, so a
// refused password is tried once however many Claudes share it.
//
// A Claude can also ask for a new sign-in while it still holds one, which
// nothing on disk tells. For that a person has the mailbox looked at from the
// row, whoever is signed in, and chooses what happens with the mail found.
//
// Links and passwords stay in this process and the ones it hands them to. What
// `snapshot` returns, for the window to show, never holds either.

const LOOK_MS = 10 * 1000;
const FRONT_MS = 10 * 60 * 1000;
// Someone away from the Mac this long is not about to ask for a sign-in mail.
const AWAY_S = 10 * 60;
const CONFIRM_MS = 60 * 1000;
const CONNECT_MS = 15 * 1000;
const CHECK_MS = 30 * 1000;
const FILES_MS = 2000;
// How long a locked keychain is left alone before it is asked again.
const LOCKED_MS = 60 * 1000;
// A connection that fails once usually works the next time.
const FAILURES_TOLD = 3;

// What asking again cannot mend. Repeating a refused password could lock the
// account, so these wait for the person.
const LASTING = ['MAIL_LOGIN_FAILED', 'CERTIFICATE', 'SECURITY_MISMATCH'];

function create({ core, onChange, onNotice, openLink = () => {}, idleSeconds = () => 0, now = () => Date.now() }) {
  const { store, windows, accounts, login, server } = core.claude;
  const { client } = core.mail;

  let listing = null; // what the helper said last
  let heard = 0; // counts what it said, to tell an answer that came late
  let live = null;
  let list = [];
  let damaged = false;
  let mail = null; // the accounts, or null while the keychain is locked
  let mailRead = 0;
  let timer = null;
  let stopped = false;
  let saving = 0; // counts the saves, so one can be called off
  const marks = new Map(); // Claude id -> what is known about it beyond the list
  const boxes = new Map(); // account id -> how looking into its mailbox goes
  const followed = new Set(); // files whose changes are listened to
  const sent = new Set(); // hashes of the links handed over, or kept for a person to use

  function mark(id) {
    if (!marks.has(id)) {
      marks.set(id, {
        starting: false,
        since: null, // when it began waiting for a sign-in
        uidNext: null, // the number new mail had when its mailbox was first looked at
        frontAt: 0,
        front: false,
        sending: null,
        held: null, // the mail macOS did not let through
        problem: null, // with signing in
        openProblem: null,
        lookup: null, // the look into its mailbox a person asked for
      });
    }
    return marks.get(id);
  }

  function box(account) {
    if (!boxes.has(account)) boxes.set(account, { looking: false, looked: 0, failures: 0, problem: null });
    return boxes.get(account);
  }

  const accountOf = (id) => (mail || []).find((account) => account.id === accounts.links()[id]) || null;
  const isWaiting = (id) => Boolean(live.of(id)) && store.signedIn(id) === false;
  const publish = () => onChange(snapshot());

  // ---------------------------------------------------------------- state

  // Takes in what the helper says and works out the state of every Claude from
  // the processes, the saved list and the sign-ins on disk. Called without a
  // listing when only the files may have changed.
  function update(next = null) {
    if (next) {
      listing = next;
      heard += 1;
    }
    if (stopped || !listing) return;
    readList();
    if (!mail && now() - mailRead >= LOCKED_MS && Object.keys(accounts.links()).length > 0) readMail();
    live = windows.describe(listing, list);
    for (const id of [...marks.keys()]) {
      if (!list.some((item) => item.id === id) && !live.others.some((item) => item.folder === id)) {
        settle(marks.get(id));
        endLookup(marks.get(id));
        marks.delete(id);
      }
    }
    for (const { id } of list) {
      follow(store.configOf(id), () => update());
      advance(id, mark(id));
    }
    publish();
    look();
  }

  function readMail() {
    mail = accounts.read();
    mailRead = now();
  }

  function readList() {
    try {
      ({ claudes: list, damaged } = store.load());
    } catch {
      // The folders cannot be read just now; what is known stays on show.
      damaged = true;
      if (list.length === 0) list = [{ id: store.DEFAULT_ID, name: 'Claude' }];
    }
  }

  function advance(id, state) {
    const running = live.of(id);
    const signedIn = store.signedIn(id);
    // Settings that could not be read just now say nothing new.
    const waiting = Boolean(running) && (signedIn === null ? state.since !== null : !signedIn);
    const front = Boolean(running && running.front);
    if (state.openProblem && (front || Boolean(running) === (state.openProblem === 'OPEN_FAILED'))) state.openProblem = null;
    if (waiting && state.since === null) Object.assign(state, { since: now(), uidNext: null });
    if (!waiting && state.since !== null) {
      if (state.sending && signedIn) tell(id, 'SIGNED_IN');
      settle(state);
      Object.assign(state, { since: null, held: null, problem: null });
    }
    // One that waits is looked after without being asked.
    if (!running || waiting) endLookup(state);
    if (waiting && front && !state.front) state.frontAt = now();
    state.front = front;
  }

  // Asks who runs. What the watching helper said in the meantime is newer than
  // the answer, so the answer is dropped then.
  async function ask() {
    const before = heard;
    const answer = await windows.call(['list']);
    update(heard === before ? answer : null);
  }

  function follow(file, listener) {
    if (followed.has(file)) return;
    followed.add(file);
    fs.watchFile(file, { interval: FILES_MS, persistent: false }, listener);
  }

  function stateOf(id) {
    const state = marks.get(id);
    if (state?.starting) return 'starting';
    if (!live.of(id)) return 'off';
    if (state?.sending) return 'signing';
    return isWaiting(id) ? 'waiting' : 'running';
  }

  // What is wrong, as one code. A mailbox matters only to a Claude that waits.
  function problemOf(id) {
    const state = mark(id);
    const account = isWaiting(id) && accountOf(id);
    return state.openProblem || state.problem || (account && box(account.id).problem) || null;
  }

  function snapshot() {
    if (!listing) return { ready: false, claudes: [] };
    return {
      ready: true,
      installed: Boolean(listing.app),
      damaged,
      claudes: [
        ...list.map(({ id, name }) => ({ id, name, isDefault: id === store.DEFAULT_ID, email: accountOf(id)?.user || null, state: stateOf(id), problem: problemOf(id), lookup: lookupOf(id) })),
        ...live.others.map(({ folder }) => ({ id: folder, name: folder.split('/').pop(), elsewhere: true, email: null, state: 'running', problem: marks.get(folder)?.openProblem || null })),
      ],
    };
  }

  function lookupOf(id) {
    const { step, received = null, code = null, problem = null } = mark(id).lookup || {};
    return step ? { step, received, code, problem } : null;
  }

  function tell(id, code) {
    onNotice({ id, name: list.find((item) => item.id === id)?.name || id, code });
  }

  // ---------------------------------------------------------------- mail

  // The Claude mail for an account is meant for: of those that wait on it, the
  // one that was in front last. A mail can only be for one that already waited
  // when it arrived. None when a person has since asked to see that mail for
  // another Claude.
  function targetOf(account, found = null) {
    const links = accounts.links();
    const waiting = list.map(({ id }) => id).filter((id) => links[id] === account && isWaiting(id) && (!found || isNew(mark(id), found)));
    if (waiting.length === 0) return null;
    const last = waiting.reduce((best, id) => (mark(id).frontAt > mark(best).frontAt ? id : best));
    const asked = list.some(({ id }) => links[id] === account && mark(id).lookup?.step === 'looking' && mark(id).lookup.since >= mark(last).frontAt);
    return asked ? null : last;
  }

  function isWanted(account) {
    const id = targetOf(account);
    return id !== null && !LASTING.includes(box(account).problem) && now() - mark(id).frontAt <= FRONT_MS;
  }

  // Looks into every mailbox whose turn it is, each on its own, so a server that
  // does not answer holds up no other.
  function look() {
    clearTimeout(timer);
    if (stopped || !live) return;
    const waiting = list.filter(({ id }) => isWaiting(id) && accountOf(id));
    if (waiting.length === 0) return;
    for (const { id } of waiting) if (mark(id).front && idleSeconds() < AWAY_S) mark(id).frontAt = now();
    let next = LOOK_MS;
    for (const account of new Set(waiting.map(({ id }) => accountOf(id)))) {
      const state = box(account.id);
      if (state.looking || !isWanted(account.id)) continue;
      const early = state.looked + LOOK_MS - now();
      if (early > 0) next = Math.min(next, early);
      else lookIn(account, state);
    }
    // The next turn comes even with nothing to look at, because a person can
    // return to a Claude that stayed in front all along.
    timer = setTimeout(look, next);
  }

  async function lookIn(account, state) {
    Object.assign(state, { looking: true, looked: now() });
    let found;
    let code = null;
    try {
      found = await inTime(login.check(account, { now: now(), timeout: CONNECT_MS, deadline: CHECK_MS }));
      const id = targetOf(account.id);
      if (id && found.other >= mark(id).since) code = 'OTHER_ADDRESS';
    } catch (err) {
      code = reason(err);
    }
    state.looking = false;
    // The account was changed or tried again meanwhile: this answer is about the
    // one before.
    if (stopped || boxes.get(account.id) !== state) return;
    const changed = state.problem !== code;
    state.problem = code;
    state.failures = found ? 0 : state.failures + 1;
    if (changed) publish();
    if (!found) {
      const id = targetOf(account.id);
      if (id && (LASTING.includes(code) ? changed : state.failures === FAILURES_TOLD)) tell(id, code);
    } else {
      const links = accounts.links();
      for (const [id, claude] of marks) if (links[id] === account.id && claude.since !== null) claude.uidNext ??= found.uidNext;
      if (found.mail) await deliver(account.id, found.mail);
    }
    look();
  }

  // A server can stop answering at any point of a conversation.
  async function inTime(work) {
    let late;
    const limit = new Promise((resolve, reject) => {
      late = setTimeout(() => reject(Object.assign(new Error('The mail server stopped answering.'), { code: 'MAIL_CONNECT_FAILED' })), CHECK_MS);
    });
    try {
      return await Promise.race([work, limit]);
    } finally {
      clearTimeout(late);
    }
  }

  // Whether a mail arrived after the Claude began waiting. The mail server's
  // clock can differ from this one, so a number above those the mailbox held at
  // the first look counts as well as a later time, which is given in whole
  // seconds.
  function isNew(state, { uid, received }) {
    return (state.uidNext !== null && uid >= state.uidNext) || received >= Math.floor(state.since / 1000) * 1000;
  }

  // Sends a link to the Claude it is for. `asked` says that macOS has only just
  // asked the person about it.
  async function deliver(account, found, asked = false) {
    try {
      await ask();
    } catch {
      return; // Without knowing who runs, nothing is sent. The next look tries again.
    }
    const id = targetOf(account, found);
    const link = hashOf(found.link);
    if (!id || sent.has(link) || now() - found.received >= login.VALID_MS) return;
    const state = mark(id);
    sent.add(link);
    settle(state);
    const turn = { timer: null };
    Object.assign(state, { held: null, problem: null, sending: turn });
    publish();
    let result;
    try {
      ({ result } = await windows.signIn(id, found.link));
    } catch {
      result = 'error';
    }
    // Nothing was sent yet, so the mail counts as one not dealt with: it is
    // judged again from the start, now or at the next look.
    if (result === 'allowed') sent.delete(link);
    if (state.sending !== turn) return; // Signed in, quit or sent anew meanwhile.
    if (result === 'allowed') {
      settle(state);
      if (!asked) await deliver(account, found, true);
      publish();
    } else if (result === 'denied') {
      settle(state);
      Object.assign(state, { held: found, problem: 'NOT_ALLOWED' });
      publish();
      tell(id, 'NOT_ALLOWED');
    } else {
      // An error can mean that Claude took the link and was slow to say so, so
      // only a sign-in, or none within the minute, settles it.
      turn.timer = setTimeout(() => giveUp(id, state), CONFIRM_MS);
    }
  }

  const hashOf = (link) => crypto.createHash('sha256').update(link).digest('hex');

  function settle(state) {
    clearTimeout(state.sending?.timer);
    state.sending = null;
  }

  function giveUp(id, state) {
    settle(state);
    state.problem = 'NOT_SIGNED_IN';
    publish();
    tell(id, 'NOT_SIGNED_IN');
  }

  // ---------------------------------------------------------------- asked for

  // Looks for a sign-in mail of the last ten minutes, read or not, and keeps
  // looking until one comes. The steps are looking, then link or code, and for a
  // link sending and sent; none when no mail came, and problem.
  async function checkMail(id) {
    const state = mark(id);
    endLookup(state);
    if (stateOf(id) === 'running' && accountOf(id)) {
      state.lookup = { step: 'looking', since: now(), failures: 0, other: false, timer: null };
      publish();
      await seek(id, state, state.lookup);
    } else publish();
  }

  async function seek(id, state, lookup) {
    const show = (step, more) => {
      Object.assign(lookup, { step, ...more });
      publish();
    };
    const again = () => {
      lookup.timer = setTimeout(() => seek(id, state, lookup), LOOK_MS);
    };
    const account = accountOf(id);
    let found = null;
    let code = null;
    try {
      if (account) found = await inTime(login.check(account, { now: now(), timeout: CONNECT_MS, deadline: CHECK_MS, read: true }));
    } catch (err) {
      code = reason(err);
    }
    if (stopped || state.lookup !== lookup) return;
    // The address was taken off this Claude meanwhile.
    if (!account) return stopMail(id);
    if (code) {
      lookup.failures += 1;
      if (LASTING.includes(code) || lookup.failures >= FAILURES_TOLD) show('problem', { problem: code });
      else again();
      return;
    }
    lookup.failures = 0;
    lookup.other ||= Boolean(found.other);
    // A link already used is no news, and one for a Claude that waits and was in
    // front since is left to it.
    const link = found.mail && !sent.has(hashOf(found.mail.link)) && !targetOf(account.id, found.mail) ? found.mail.link : null;
    if (found.code || link) {
      const { received } = found.code || found.mail;
      if (!found.code) {
        lookup.link = link;
        sent.add(hashOf(link));
      }
      lookup.timer = setTimeout(() => stopMail(id), Math.max(0, received + login.VALID_MS - now()));
      show(found.code ? 'code' : 'link', { received, code: found.code?.code || null });
    } else if (now() - lookup.since < FRONT_MS) again();
    else show(lookup.other ? 'problem' : 'none', { problem: lookup.other ? 'OTHER_ADDRESS' : null });
  }

  // Hands the link that was found to that Claude and shows it, or opens it in
  // the browser. Whether the Claude took it cannot be told from outside while it
  // still holds its earlier sign-in, so the row only says that it was sent.
  async function useMail(id, where) {
    const state = mark(id);
    const { lookup } = state;
    if (!lookup?.link || !['link', 'sent'].includes(lookup.step)) return;
    clearTimeout(lookup.timer);
    if (where === 'browser') {
      lookup.used = true;
      openLink(lookup.link);
      return stopMail(id);
    }
    lookup.step = 'sending';
    publish();
    let result;
    try {
      ({ result } = await windows.signIn(id, lookup.link));
      // macOS has only just asked the person, and nothing was sent yet.
      if (result === 'allowed') ({ result } = await windows.signIn(id, lookup.link));
    } catch {
      result = 'error'; // It may have taken the link and been slow to say so.
    }
    if (stopped || state.lookup !== lookup) return;
    if (result === 'denied') {
      sent.delete(hashOf(lookup.link));
      Object.assign(lookup, { step: 'problem', problem: 'NOT_ALLOWED', link: null });
      return publish();
    }
    Object.assign(lookup, { step: 'sent', used: true, timer: setTimeout(() => stopMail(id), CONFIRM_MS) });
    await bring(id);
  }

  function stopMail(id) {
    endLookup(mark(id));
    publish();
  }

  // A link nobody used can be found again.
  function endLookup(state) {
    const { lookup } = state;
    if (!lookup) return;
    clearTimeout(lookup.timer);
    if (lookup.link && !lookup.used && lookup.step !== 'sending') sent.delete(hashOf(lookup.link));
    state.lookup = null;
  }

  function reason(err) {
    const code = String(err?.code || err?.cause?.code || '');
    if (code === 'MAIL_LOGIN_FAILED' || code === 'MAIL_CONNECT_FAILED') return code;
    if (server.CERTIFICATE.test(code)) return 'CERTIFICATE';
    // The server answered, but not in the kind of encryption that was chosen.
    if (err?.tlsFailed || /^(ERR_SSL_|EPROTO)/.test(code)) return 'SECURITY_MISMATCH';
    return 'MAIL_FAILED';
  }

  // ---------------------------------------------------------------- actions

  async function open(id) {
    const state = mark(id);
    if (state.starting) return;
    state.starting = stateOf(id) === 'off';
    if (state.starting) publish();
    await bring(id);
    // Whoever comes back to it has probably allowed what was refused before.
    if (state.problem === 'NOT_ALLOWED') await retry(id);
  }

  async function bring(id) {
    const state = mark(id);
    let problem = null;
    try {
      if ((await windows.open(crypto.randomUUID(), id)) === 'hidden') problem = 'HIDDEN';
      if (state.starting) await ask();
    } catch {
      problem = 'OPEN_FAILED';
    }
    Object.assign(state, { starting: false, openProblem: problem });
    publish();
  }

  // One after another, but all of them shown as starting from the first moment.
  async function openAll() {
    const off = list.map(({ id }) => id).filter((id) => stateOf(id) === 'off');
    for (const id of off) mark(id).starting = true;
    publish();
    for (const id of off) await bring(id);
  }

  // Tries again what a row says went wrong with signing in.
  async function retry(id) {
    const state = mark(id);
    const account = accounts.links()[id];
    const { held } = state;
    Object.assign(state, { held: null, problem: null, frontAt: now() });
    boxes.delete(account);
    publish();
    if (held) {
      sent.delete(hashOf(held.link));
      await deliver(account, held);
    }
    update();
  }

  // Adds a Claude, or changes the name and the address of one. An address that
  // is already stored needs no password; any other is stored once its server
  // has accepted it, or unchecked when the person asks for that because the
  // server cannot be reached.
  async function save(form) {
    const turn = (saving += 1);
    const text = (key) => String(form?.[key] ?? '').trim();
    const id = form?.id || null;
    try {
      store.checkName(store.load().claudes, text('name'), id);
    } catch (err) {
      return { ok: false, field: 'name', code: err.code };
    }
    const chosen = text('email') ? await chooseAccount(form, text) : { ok: true, id: null };
    if (!chosen.ok) return chosen;
    if (turn !== saving) return { ok: false, code: 'CANCELLED' };
    let made = null;
    try {
      made = await windows.exclusive(crypto.randomUUID(), async () => {
        if (turn !== saving) return { ok: false, code: 'CANCELLED' };
        const stored = chosen.account ? accounts.save(chosen.account) : chosen;
        if (!stored.ok) return stored;
        try {
          const entry = id ? store.rename(id, text('name')) : store.add(text('name'));
          const same = !chosen.account && accounts.links()[entry.id] === stored.id;
          accounts.link(entry.id, stored.id);
          return { ok: true, id: entry.id, account: stored.id, same };
        } finally {
          if (stored.id) accounts.drop(stored.id);
        }
      });
    } catch {
      return { ok: false, code: 'NOT_SAVED' };
    }
    if (!made.ok) return made;
    // A new name alone does not try a refused password once more.
    if (!made.same || boxes.get(made.account)?.problem !== 'MAIL_LOGIN_FAILED') boxes.delete(made.account);
    if (!made.same && marks.has(made.id)) Object.assign(mark(made.id), { uidNext: null, held: null, problem: null });
    refresh();
    if (!id) open(made.id);
    return { ok: true, id: made.id };
  }

  // The account for a form: { id } of a stored one used as it is, or { account }
  // to be stored, which its server has accepted.
  async function chooseAccount(form, text) {
    const stored = accounts.read();
    if (!stored) return { ok: false, code: 'NOT_SAVED' };
    const known = stored.find((item) => accounts.sameUser(item.user, text('email')));
    const password = String(form.password ?? '');
    const account = { user: text('email'), password: password || known?.password || '', server: text('server'), port: text('port'), security: text('security') };
    const same = known && !password && ['server', 'port', 'security'].every((key) => String(known[key]) === account[key]);
    if (same) return { ok: true, id: known.id };
    const problem = accounts.check(account);
    if (problem) return { ok: false, ...problem };
    account.port = Number(account.port);
    if (form.skipCheck !== true) {
      try {
        await inTime(client.verify(account, { timeout: CONNECT_MS, deadline: CHECK_MS }));
      } catch (err) {
        return { ok: false, code: reason(err) };
      }
    }
    return { ok: true, account };
  }

  // The form was closed while its account was being checked: nothing is stored.
  function cancelSave() {
    saving += 1;
  }

  // What the form can fill in for an address: the server, and whether its
  // password is stored. null for something that is no address.
  function suggest(email) {
    const user = String(email ?? '').trim();
    const known = (mail || []).find((account) => accounts.sameUser(account.user, user));
    if (!known && !accounts.isAddress(user)) return null;
    const { server: host = '', port = '', security = '' } = known || server.suggest(user, mail || []) || {};
    return { server: host, port, security, stored: Boolean(known) };
  }

  // Reads everything again, for a change made elsewhere such as the command line.
  function refresh() {
    readMail();
    try {
      const { claudes, damaged: lost } = store.load();
      // A list that is gone altogether was not emptied by a person, and a
      // password forgotten because of it could not be brought back.
      if (!lost && fs.existsSync(store.FILE)) accounts.prune(claudes);
    } catch {
      // Nothing is taken away while it is unclear which Claudes there are.
    }
    update();
  }

  function start() {
    try {
      accounts.adopt(store.load().claudes.filter((item) => item.id !== store.DEFAULT_ID));
    } catch {
      // The next start tries again.
    }
    follow(store.FILE, refresh);
    refresh();
  }

  function stop() {
    stopped = true;
    for (const file of followed) fs.unwatchFile(file);
    clearTimeout(timer);
    for (const state of marks.values()) {
      settle(state);
      endLookup(state);
    }
  }

  return { start, stop, update, refresh, snapshot, open, openAll, retry, checkMail, useMail, stopMail, save, cancelSave, suggest, probe: (host) => server.probe(String(host ?? '').trim()) };
}

module.exports = { create };
