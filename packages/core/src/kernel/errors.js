'use strict';

// Every failure surfaces a stable code, a message for the person reading it and
// a hint that tells an agent what to do next. Agents build their retry from the
// hint, so a hint must name a concrete next command whenever one exists.

const EXIT = {
  OK: 0,
  FAILED: 1,
  USAGE: 2,
  NEEDS_CONFIRM: 3,
  NEEDS_PRIVILEGE: 4,
  PLAN_MISMATCH: 5,
  PARTIAL: 6,
  LOCKED: 7,
};

const CODES = {
  // Usage and input
  UNKNOWN_TASK: EXIT.USAGE,
  INVALID_INPUT: EXIT.USAGE,
  MISSING_INPUT: EXIT.USAGE,

  // Targets
  SRC_NOT_FOUND: EXIT.FAILED,
  DEST_EXISTS: EXIT.FAILED,
  NOT_AN_ARCHIVE: EXIT.FAILED,
  NOT_A_FOLDER: EXIT.FAILED,
  NOT_AN_IMAGE: EXIT.FAILED,
  UNKNOWN_TARGET: EXIT.USAGE,
  NEEDS_ACKNOWLEDGEMENT: EXIT.NEEDS_CONFIRM,
  UNKNOWN_APP: EXIT.USAGE,
  APP_PROTECTED: EXIT.FAILED,
  APP_RUNNING: EXIT.FAILED,
  APP_CLOUD_CONNECTED: EXIT.FAILED,
  NOTHING_PENDING: EXIT.FAILED,
  HELPER_MISSING: EXIT.FAILED,
  NOT_KEPT: EXIT.FAILED,
  NO_IMAGE: EXIT.FAILED,
  TUNNEL_NOT_INSTALLED: EXIT.FAILED,
  MAIL_NOT_CONFIGURED: EXIT.FAILED,
  MAIL_LOGIN_FAILED: EXIT.FAILED,
  MAIL_CONNECT_FAILED: EXIT.FAILED,
  MAIL_MAILBOX_MISSING: EXIT.FAILED,
  MAIL_NO_START: EXIT.USAGE,
  MAIL_SEND_NOT_CONFIGURED: EXIT.FAILED,
  MAIL_SEND_REFUSED: EXIT.FAILED,
  MAIL_MESSAGE_MISSING: EXIT.FAILED,
  MAIL_ATTACHMENT_MISSING: EXIT.USAGE,
  MAIL_ATTACHMENT_AMBIGUOUS: EXIT.USAGE,
  MAIL_ATTACHMENT_TOO_LARGE: EXIT.FAILED,
  MCP_NOT_INSTALLED: EXIT.FAILED,
  MCP_CLIENT_MISSING: EXIT.FAILED,
  MCP_CLIENT_CONFIG_BROKEN: EXIT.FAILED,
  MCP_REGISTER_FAILED: EXIT.FAILED,
  MCP_UNREGISTER_FAILED: EXIT.FAILED,
  CLAUDE_UNKNOWN: EXIT.USAGE,
  CLAUDE_NAME_INVALID: EXIT.USAGE,
  CLAUDE_NAME_TAKEN: EXIT.USAGE,
  CLAUDE_NOT_INSTALLED: EXIT.FAILED,
  CLAUDE_START_FAILED: EXIT.FAILED,
  CLAUDE_NOT_RUNNING: EXIT.FAILED,
  CLAUDE_QUIT_FAILED: EXIT.FAILED,
  CLAUDE_RUNNING: EXIT.FAILED,
  CLAUDE_PROTECTED: EXIT.FAILED,
  CLAUDE_REMOVE_FAILED: EXIT.FAILED,

  // Safety gates
  NEEDS_CONFIRM: EXIT.NEEDS_CONFIRM,
  PLAN_MISMATCH: EXIT.PLAN_MISMATCH,
  NEEDS_PRIVILEGE: EXIT.NEEDS_PRIVILEGE,
  OUTSIDE_HOME: EXIT.FAILED,
  PATH_ESCAPE: EXIT.FAILED,
  LOCKED: EXIT.LOCKED,

  // Encoding
  ENCODING_AMBIGUOUS: EXIT.FAILED,

  // Partial completion
  PARTIAL: EXIT.PARTIAL,
};

class TaskError extends Error {
  constructor(code, message, options = {}) {
    super(message);
    this.name = 'TaskError';
    this.code = code;
    this.hint = options.hint || null;
    this.retryable = options.retryable === true;
    this.details = options.details || null;
  }

  get exitCode() {
    return CODES[this.code] ?? EXIT.FAILED;
  }

  toJSON() {
    const out = { code: this.code, message: this.message };
    if (this.hint) out.hint = this.hint;
    out.retryable = this.retryable;
    if (this.details) out.details = this.details;
    return out;
  }
}

// What a front end reports for any failure: a TaskError as it describes
// itself, anything else as a generic failure.
function toPayload(err) {
  return err instanceof TaskError ? err.toJSON() : { code: 'FAILED', message: err.message, retryable: false };
}

function fail(code, message, options) {
  throw new TaskError(code, message, options);
}

module.exports = { EXIT, CODES, TaskError, fail, toPayload };
