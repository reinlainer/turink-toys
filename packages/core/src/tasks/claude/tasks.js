'use strict';

const fs = require('fs');
const { defineTask } = require('../../kernel/manifest');
const { register } = require('../../kernel/registry');
const { fail } = require('../../kernel/errors');
const { row } = require('../../kernel/present');
const { assertUnderHome } = require('../../kernel/paths');
const trash = require('../../kernel/trash');
const accounts = require('./mail-accounts');
const store = require('./store');
const windows = require('./windows');

// Several Claude desktop apps side by side, each signed in to its own account.
// The mail address a Claude can be given, and signing in with what arrives
// there, is not a task: the app alone does that, so no caller receives a
// password or a sign-in link.

const ID_INPUT = {
  label: 'Claude',
  type: 'string',
  positional: true,
  description: 'The id claude.list reports, such as "default" or "claude-2".',
};

register(
  defineTask({
    id: 'claude.list',
    title: 'List Claudes',
    summary: 'List the Claude desktop apps kept side by side, which run and which need a sign-in',
    whenToUse:
      'Seeing which Claudes exist, which are running and which have nobody signed in, before opening, renaming, quitting or removing one. Reports only whether a sign-in is present, never whose.',
    risk: 'read',
    cost: 'cheap',
    idempotent: true,
    errors: ['HELPER_MISSING'],
    input: { type: 'object', properties: {} },
    output: {
      type: 'object',
      properties: {
        installed: { type: 'boolean', description: 'Whether the Claude desktop app is on this Mac.' },
        claudes: {
          type: 'array',
          description: 'Each as { id, name, isDefault, folder, running, signedIn }. isDefault marks the one opened from the Dock. signedIn is null when it could not be told.',
        },
        others: { type: 'array', description: 'Running Claudes started elsewhere on a data folder that is not in the list, as { folder }.' },
        damaged: { type: 'boolean', description: 'Whether the saved list could not be read, so names were made from the folders.' },
      },
    },
    examples: [{ description: 'See every Claude', command: 'turink-toys claude.list --json' }],
    present(result, t) {
      return {
        rows: ((result && result.claudes) || []).map((item) =>
          row(
            `${item.name} (${item.id})`,
            [
              item.running ? t('result.claudeRunning', 'Running') : t('result.claudeOff', 'Off'),
              item.signedIn === false ? t('result.claudeSignIn', 'Sign-in needed') : null,
            ]
              .filter(Boolean)
              .join(' · '),
            item.running ? 'good' : null
          )
        ),
      };
    },
    async execute() {
      const { claudes, damaged } = store.load();
      const now = await windows.state(claudes);
      return {
        installed: now.installed,
        claudes: claudes.map(({ id, name }) => ({
          id,
          name,
          isDefault: id === store.DEFAULT_ID,
          folder: store.folderOf(id),
          running: Boolean(now.of(id)),
          signedIn: store.signedIn(id),
        })),
        others: now.others.map(({ folder }) => ({ folder })),
        damaged,
      };
    },
  })
);

register(
  defineTask({
    id: 'claude.create',
    title: 'Add a Claude',
    summary: 'Add another Claude with a name and a data folder of its own',
    whenToUse:
      'Adding a Claude for one more account. It gets an empty data folder, so a person signs in there once. Nothing starts until claude.open is called with the id this returns.',
    risk: 'create',
    cost: 'instant',
    idempotent: false,
    errors: ['CLAUDE_NAME_INVALID', 'CLAUDE_NAME_TAKEN', 'LOCKED'],
    input: {
      type: 'object',
      required: ['name'],
      properties: {
        name: { label: 'Name', type: 'string', description: 'The name to show it under, up to 60 characters. Each Claude needs a different one.' },
      },
    },
    output: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'The id for the other claude tasks.' },
        name: { type: 'string', description: 'The name saved.' },
      },
    },
    examples: [{ description: 'Add a Claude for work', command: 'turink-toys claude.create --name Work --json' }],
    present(result, t) {
      return { rows: result && result.id ? [row(t('result.claudeAdded', 'Added'), `${result.name} (${result.id})`, 'good')] : [] };
    },
    async execute(run, input) {
      return windows.exclusive(run.id, async () => {
        const made = store.add(input.name);
        // An id can come free and be given out again; its address must not.
        accounts.link(made.id);
        return made;
      });
    },
  })
);

register(
  defineTask({
    id: 'claude.open',
    title: 'Open a Claude',
    summary: 'Start a Claude, or bring its window to the front when it already runs',
    whenToUse:
      'Switching to one of the Claudes. One that is off starts as a separate process with its own data folder; one that runs comes to the front and is never started twice. state "hidden" means its window is closed and macOS did not allow opening it again.',
    risk: 'create',
    cost: 'cheap',
    idempotent: true,
    errors: ['CLAUDE_UNKNOWN', 'CLAUDE_NOT_INSTALLED', 'CLAUDE_START_FAILED', 'HELPER_MISSING', 'LOCKED'],
    input: {
      type: 'object',
      required: ['id'],
      properties: {
        id: { ...ID_INPUT, description: `${ID_INPUT.description} The folder of an entry under others also works while it runs.` },
      },
    },
    output: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'The Claude acted on.' },
        state: { type: 'string', description: 'started, shown or hidden.' },
      },
    },
    examples: [{ description: 'Open the second Claude', command: 'turink-toys claude.open claude-2' }],
    present(result, t) {
      const shown = {
        started: t('result.claudeStarted', 'Started'),
        shown: t('result.claudeShown', 'Brought to the front'),
        hidden: t('result.claudeHidden', 'Its closed window could not be opened'),
      };
      return { rows: result && result.id ? [row(result.id, shown[result.state], result.state === 'hidden' ? 'warn' : 'good')] : [] };
    },
    async execute(run, input) {
      return { id: input.id, state: await windows.open(run.id, input.id) };
    },
  })
);

register(
  defineTask({
    id: 'claude.rename',
    title: 'Rename a Claude',
    summary: 'Change the name a Claude is shown under',
    whenToUse: 'Giving a Claude a clearer name in the list. Its data folder, sign-in and running state stay as they are.',
    risk: 'mutate',
    cost: 'instant',
    idempotent: true,
    preference: true,
    errors: ['CLAUDE_UNKNOWN', 'CLAUDE_NAME_INVALID', 'CLAUDE_NAME_TAKEN', 'LOCKED'],
    input: {
      type: 'object',
      required: ['id', 'name'],
      properties: {
        id: ID_INPUT,
        name: { label: 'Name', type: 'string', description: 'The new name, up to 60 characters. Each Claude needs a different one.' },
      },
    },
    output: {
      type: 'object',
      properties: { id: { type: 'string', description: 'The Claude renamed.' }, name: { type: 'string', description: 'The name saved.' } },
    },
    examples: [{ description: 'Call the second Claude "Work"', command: 'turink-toys claude.rename claude-2 --name Work' }],
    present(result, t) {
      return { rows: result && result.name ? [row(t('result.name', 'Name'), result.name)] : [] };
    },
    async execute(run, input) {
      const { id, name } = store.rename(input.id, input.name);
      return { id, name };
    },
  })
);

register(
  defineTask({
    id: 'claude.reorder',
    title: 'Reorder Claudes',
    summary: 'Move an added Claude to another place in the list',
    whenToUse:
      'Changing the order Claudes are listed in. Position counts the added ones, 1 being right below the default Claude, which always stays first; a number past the end moves it to the bottom. Nothing else about a Claude changes.',
    risk: 'mutate',
    cost: 'instant',
    idempotent: true,
    preference: true,
    errors: ['CLAUDE_UNKNOWN', 'LOCKED'],
    input: {
      type: 'object',
      required: ['id', 'position'],
      properties: {
        id: ID_INPUT,
        position: { label: 'Position', type: 'integer', minimum: 1, description: 'Where to put it among the added ones, counting from 1 at the top.' },
      },
    },
    output: {
      type: 'object',
      properties: { id: { type: 'string', description: 'The Claude moved.' }, position: { type: 'integer', description: 'Where it ended up among the added ones.' } },
    },
    examples: [{ description: 'Put the third Claude right below the default one', command: 'turink-toys claude.reorder claude-3 --position 1' }],
    present(result, t) {
      return { rows: result && result.position ? [row(t('result.position', 'Position'), String(result.position))] : [] };
    },
    async execute(run, input) {
      return store.reorder(input.id, input.position);
    },
  })
);

register(
  defineTask({
    id: 'claude.quit',
    title: 'Quit a Claude',
    summary: 'Quit one running Claude and leave the others alone',
    whenToUse:
      'Closing one Claude. Whatever runs in it stops, including an agent session calling this, so the plan names the one to be quit and it has to be confirmed. The sign-in stays. quit is false when it is still open after ten seconds, for example because it is asking about unfinished work.',
    risk: 'destroy',
    cost: 'cheap',
    idempotent: true,
    errors: ['CLAUDE_UNKNOWN', 'CLAUDE_NOT_RUNNING', 'CLAUDE_QUIT_FAILED', 'HELPER_MISSING', 'NEEDS_CONFIRM', 'PLAN_MISMATCH', 'LOCKED'],
    input: { type: 'object', required: ['id'], properties: { id: ID_INPUT } },
    output: {
      type: 'object',
      properties: { id: { type: 'string', description: 'The Claude acted on.' }, quit: { type: 'boolean', description: 'Whether it has ended.' } },
    },
    examples: [
      { description: 'See what would be quit', command: 'turink-toys claude.quit claude-2 --json' },
      { description: 'Confirm the plan returned by the previous call', command: 'turink-toys claude.quit claude-2 --confirm sha256:… --json' },
    ],
    async plan(run, input) {
      const { claudes } = store.load();
      const { id, name } = store.find(claudes, input.id);
      const process = (await windows.state(claudes)).of(id);
      if (!process) fail('CLAUDE_NOT_RUNNING', `"${name}" is not running.`, { details: { name } });
      return { items: [{ id, name, pid: process.pid, path: store.folderOf(id) }], summary: `Quit "${name}" and stop the work in it` };
    },
    present(result, t) {
      if (!result || !result.id) return { rows: [] };
      return { rows: [row(result.id, result.quit ? t('result.claudeQuit', 'Quit') : t('result.claudeStillOpen', 'Still open'), result.quit ? 'good' : 'warn')] };
    },
    async execute(run, input) {
      const outcome = await windows.quit(input.id);
      if (outcome.result === 'error') fail('CLAUDE_QUIT_FAILED', outcome.message || 'Claude could not be quit.', { retryable: true });
      return { id: input.id, quit: outcome.result !== 'waiting' };
    },
  })
);

register(
  defineTask({
    id: 'claude.remove',
    title: 'Remove a Claude',
    summary: 'Move a Claude\'s data folder to the Trash and take it off the list',
    whenToUse:
      'Getting rid of a Claude that is no longer used. Its sign-in, settings and session list go to the Trash. It has to be quit first, and the one opened from the Dock cannot be removed. Putting the folder back from the Trash brings it back to the list.',
    risk: 'destroy',
    cost: 'cheap',
    idempotent: false,
    errors: ['CLAUDE_UNKNOWN', 'CLAUDE_PROTECTED', 'CLAUDE_RUNNING', 'CLAUDE_REMOVE_FAILED', 'HELPER_MISSING', 'NEEDS_CONFIRM', 'PLAN_MISMATCH', 'LOCKED'],
    input: { type: 'object', required: ['id'], properties: { id: ID_INPUT } },
    output: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'The Claude removed.' },
        trashed: { type: 'array', description: 'The folder moved, with its original location and its name in the Trash. Empty when it had none.' },
      },
    },
    examples: [
      { description: 'See what would be moved to the Trash', command: 'turink-toys claude.remove claude-3 --json' },
      { description: 'Confirm the plan returned by the previous call', command: 'turink-toys claude.remove claude-3 --confirm sha256:… --json' },
    ],
    async plan(run, input) {
      const { claudes } = store.load();
      const { id, name } = store.find(claudes, input.id);
      if (id === store.DEFAULT_ID) {
        fail('CLAUDE_PROTECTED', 'The Claude opened from the Dock cannot be removed here.', { hint: 'Remove one of the others, or uninstall Claude with apps.uninstall.' });
      }
      const now = await windows.state(claudes);
      if (now.of(id) || now.unknown > 0) {
        fail('CLAUDE_RUNNING', `"${name}" is running, or it could not be told whether it is.`, {
          hint: `Run "turink-toys claude.quit ${id}" first.`,
          details: { name },
        });
      }
      const folder = assertUnderHome(store.folderOf(id));
      return { items: [{ id, name, path: folder, present: fs.existsSync(folder) }], summary: `Move "${name}" to the Trash` };
    },
    present(result, t) {
      return { rows: result && result.id ? [row(t('result.claudeRemoved', 'Moved to the Trash'), result.id, 'good')] : [] };
    },
    async execute(run, input, plan) {
      const [item] = plan.items;
      const trashed = [];
      if (item.present) {
        const outcome = await trash.moveToTrash(item.path);
        if (!outcome.ok) fail('CLAUDE_REMOVE_FAILED', `The data folder could not be moved to the Trash: ${outcome.reason}`, { retryable: true });
        trashed.push({ from: item.path, trashName: outcome.trashName });
      }
      store.forget(item.id);
      accounts.link(item.id);
      return { id: item.id, trashed };
    },
  })
);
