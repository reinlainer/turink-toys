'use strict';

// Stands in for the keychain tool where the Claudes' mail accounts are kept:
// holds one secret and records each call. Nothing reaches the real keychain.
function fakeKeychain(accounts) {
  const state = { secret: null, calls: [], refuse: false, locked: false };
  accounts.io.security = (args, options = {}) => {
    state.calls.push({ args, input: options.input || '' });
    if (state.locked) return { status: 36, stdout: '' };
    if (args[0] === 'find-generic-password') return state.secret === null ? { status: 44, stdout: '' } : { status: 0, stdout: `${state.secret}\n` };
    if (state.refuse) return { status: 1, stdout: '' };
    state.secret = /-w "([^"]*)"/.exec(options.input)[1];
    return { status: 0, stdout: '' };
  };
  return state;
}

module.exports = { fakeKeychain };
