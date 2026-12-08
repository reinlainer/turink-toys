'use strict';

const keychain = require('./keychain');
const { fail } = require('../../kernel/errors');

// What every mail failure that only a person can fix tells the caller.
const REENTER = 'A person has to enter the account again on the MCP screen of the Turink Toys window.';

// The stored account, or a failure that tells the caller a person has to enter
// it first. An agent cannot do that step: the password is typed by a person in
// the window.
function require_() {
  const account = keychain.read();
  if (!account) {
    fail('MAIL_NOT_CONFIGURED', 'No mail account is stored on this Mac.', {
      hint: 'A person has to enter the server, account and password on the MCP screen of the Turink Toys window.',
    });
  }
  if (account.damaged) {
    fail('MAIL_NOT_CONFIGURED', 'The stored mail account could not be read.', {
      hint: REENTER,
    });
  }
  return account;
}

module.exports = { require: require_, REENTER };
