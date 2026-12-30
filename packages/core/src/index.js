'use strict';

// Loading the task modules registers them. Front ends require this file and
// then read the registry, so adding a task means adding one require below.
require('./tasks/archive/compress');
require('./tasks/archive/extract');
require('./tasks/archive/inspect');
require('./tasks/archive/verify');
require('./tasks/disk/targets');
require('./tasks/disk/report');
require('./tasks/disk/clean');
require('./tasks/disk/restore');
require('./tasks/power/status');
require('./tasks/power/lid');
require('./tasks/power/lid-access');
require('./tasks/tunnel/status');
require('./tasks/tunnel/enable');
require('./tasks/tunnel/target');
require('./tasks/tunnel/install');
require('./tasks/tunnel/uninstall');
require('./tasks/power/keep-awake');
require('./tasks/apps/list');
require('./tasks/apps/uninstall');
require('./tasks/apps/restore');
require('./tasks/apps/cleanup');
require('./tasks/folders/list');
require('./tasks/folders/add');
require('./tasks/folders/remove');
require('./tasks/folders/reorder');
require('./tasks/folders/rename');
require('./tasks/folders/open');
require('./tasks/folders/group-tasks');
require('./tasks/images/list');
require('./tasks/images/count');
require('./tasks/images/default-app');
require('./tasks/images/set-default-app');
require('./tasks/images/selected');
require('./tasks/images/select');
require('./tasks/images/copy');
require('./tasks/images/move');
require('./tasks/images/trash');
require('./tasks/images/restore');
require('./tasks/mouse/status');
require('./tasks/mouse/reverse');
require('./tasks/mouse/capture');
require('./tasks/clipboard/list');
require('./tasks/clipboard/save');
require('./tasks/clipboard/copy');
require('./tasks/clipboard/collect');
require('./tasks/mail/status');
require('./tasks/mail/fetch');
require('./tasks/mail/commit');
require('./tasks/mail/send');
require('./tasks/mail/attachment');
require('./tasks/mcp/tasks');
require('./tasks/claude/tasks');

module.exports = {
  registry: require('./kernel/registry'),
  manifest: require('./kernel/manifest'),
  execute: require('./kernel/execute'),
  usage: require('./kernel/usage'),
  journal: require('./kernel/journal'),
  errors: require('./kernel/errors'),
  i18n: require('./i18n'),
  settings: require('./kernel/settings'),
  present: require('./kernel/present'),
  format: require('./kernel/format'),
  paths: require('./kernel/paths'),
  // The viewer decides what to draw from the same table the tasks use.
  images: require('./tasks/images/formats'),
  // The window runs the collecting helper itself and needs to know where.
  clipboard: require('./tasks/clipboard/store'),
  // The window shows the helper in Finder, from where it is added to the
  // permission list.
  mouse: require('./tasks/mouse/helper'),
  // The window enters the mail account itself rather than through a task, so
  // the password never reaches the task kernel, the journal or an agent.
  mail: {
    keychain: require('./tasks/mail/keychain'),
    client: require('./tasks/mail/client'),
    smtp: require('./tasks/mail/smtp'),
  },
  // What the app needs to watch the Claudes and sign one in from its mail. No
  // task returns an address, a password or a link from here either.
  claude: {
    store: require('./tasks/claude/store'),
    windows: require('./tasks/claude/windows'),
    accounts: require('./tasks/claude/mail-accounts'),
    login: require('./tasks/claude/login-mail'),
    server: require('./tasks/claude/mail-server'),
  },
};
