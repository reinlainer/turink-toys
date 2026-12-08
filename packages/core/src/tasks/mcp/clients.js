'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');
const { fail } = require('../../kernel/errors');
const jsonFile = require('../../kernel/json-file');

// The agent clients Turink Toys can register itself with. Each one keeps its
// list of MCP servers in its own place: Claude Desktop in a settings file that
// is edited here, the others behind their own command line, which is used so
// that their files are only ever written by them.

const NAME = 'turink-toys';
const ARGS = ['mcp'];

// The launcher inside the installed application. It finds its bundle from its
// own location, so it only works from there; a checkout of the source has no
// command an agent could start.
function command() {
  const launcher = path.resolve(__dirname, '../../../../cli/bin/turink-toys');
  if (!/\.app\/Contents\/Resources\/app\/packages\/cli\/bin\/turink-toys$/.test(launcher)) return null;
  return fs.existsSync(launcher) ? launcher : null;
}

// A window started from Finder gets a short PATH that leaves out where these
// command line tools are usually installed.
function searchPath() {
  const dirs = (process.env.PATH || '').split(':').filter(Boolean);
  for (const dir of [path.join(os.homedir(), '.local', 'bin'), '/opt/homebrew/bin', '/usr/local/bin']) {
    if (!dirs.includes(dir)) dirs.push(dir);
  }
  return dirs;
}

function findBinary(name) {
  for (const dir of searchPath()) {
    const file = path.join(dir, name);
    try {
      fs.accessSync(file, fs.constants.X_OK);
      return file;
    } catch {
      // Not in this folder.
    }
  }
  return null;
}

function run(file, args) {
  return new Promise((resolve) => {
    execFile(
      file,
      args,
      { timeout: 30000, env: { ...process.env, PATH: searchPath().join(':') } },
      (error, stdout, stderr) => resolve({ ok: !error, stdout: String(stdout), stderr: String(stderr).trim() })
    );
  });
}

function desktopFile() {
  return path.join(os.homedir(), 'Library', 'Application Support', 'Claude', 'claude_desktop_config.json');
}

// Every other setting in the file is kept, and an mcpServers list left empty is
// dropped so the file ends as it was before Turink Toys was added.
function editDesktop(change) {
  const file = desktopFile();
  let config;
  try {
    config = jsonFile.read(file) || {};
  } catch {
    fail('MCP_CLIENT_CONFIG_BROKEN', `${file} is not valid JSON, so it was left as it is.`, {
      hint: 'Fix or remove the file, then try again.',
    });
  }
  const servers = change(config.mcpServers || {});
  if (Object.keys(servers).length) config.mcpServers = servers;
  else delete config.mcpServers;
  jsonFile.write(file, config, { mode: 0o600 });
}

function entryOf(servers) {
  const entry = servers && servers[NAME];
  if (!entry || typeof entry.command !== 'string') return null;
  return { command: entry.command, args: Array.isArray(entry.args) ? entry.args : [] };
}

const CLIENTS = [
  {
    id: 'claude-desktop',
    name: 'Claude Desktop',
    restart: true,
    installed: () =>
      ['/Applications/Claude.app', path.join(os.homedir(), 'Applications', 'Claude.app'), path.dirname(desktopFile())].some((p) =>
        fs.existsSync(p)
      ),
    async read() {
      const config = jsonFile.read(desktopFile());
      return config ? entryOf(config.mcpServers) : null;
    },
    async write(launcher) {
      editDesktop((servers) => ({ ...servers, [NAME]: { command: launcher, args: ARGS } }));
    },
    async remove() {
      editDesktop(({ [NAME]: removed, ...rest }) => rest);
    },
  },
  {
    id: 'claude-code',
    name: 'Claude Code',
    binary: 'claude',
    async read() {
      const config = jsonFile.read(path.join(os.homedir(), '.claude.json'));
      return config ? entryOf(config.mcpServers) : null;
    },
    // Adding refuses a name that is already there, so an old entry goes first.
    async write(launcher, bin) {
      await run(bin, ['mcp', 'remove', '--scope', 'user', NAME]);
      return run(bin, ['mcp', 'add', '--scope', 'user', NAME, '--', launcher, ...ARGS]);
    },
    async remove(bin) {
      return run(bin, ['mcp', 'remove', '--scope', 'user', NAME]);
    },
  },
  {
    id: 'codex',
    name: 'Codex',
    binary: 'codex',
    async read(bin) {
      const out = await run(bin, ['mcp', 'get', NAME, '--json']);
      if (!out.ok) return null;
      const transport = JSON.parse(out.stdout).transport || {};
      return typeof transport.command === 'string' ? { command: transport.command, args: transport.args || [] } : null;
    },
    async write(launcher, bin) {
      return run(bin, ['mcp', 'add', NAME, '--', launcher, ...ARGS]);
    },
    async remove(bin) {
      return run(bin, ['mcp', 'remove', NAME]);
    },
  },
  {
    id: 'antigravity',
    name: 'Antigravity',
    binary: 'agy',
    // The list is a table whose last column is the command and its arguments
    // joined by spaces, which is enough to tell whether it is this launcher.
    async read(bin) {
      const out = await run(bin, ['mcp', 'list']);
      if (!out.ok) return null;
      const line = out.stdout.split('\n').find((l) => l.split(/\s+/)[0] === NAME);
      if (!line) return null;
      return { line: line.split(/\s+/).slice(3).join(' ') };
    },
    async write(launcher, bin) {
      return run(bin, ['mcp', 'add', NAME, launcher, ...ARGS]);
    },
    async remove(bin) {
      return run(bin, ['mcp', 'remove', NAME]);
    },
  },
];

function matches(entry, launcher) {
  if (!entry || !launcher) return false;
  if (entry.line !== undefined) return entry.line === [launcher, ...ARGS].join(' ');
  return entry.command === launcher && JSON.stringify(entry.args) === JSON.stringify(ARGS);
}

// Where the client's command line tool is, and whether the client is here at
// all. Found once per call and handed on, since each lookup walks the PATH.
function locate(client) {
  const bin = client.binary ? findBinary(client.binary) : null;
  return { bin, installed: client.binary ? Boolean(bin) : client.installed() };
}

// none: not registered. current: registered with this application.
// other: registered, but with a launcher somewhere else, such as an older or
// a development copy of the application.
async function status(client, launcher, { bin, installed } = locate(client)) {
  const out = { id: client.id, name: client.name, installed, state: 'none' };
  if (client.restart) out.restart = true;
  if (!installed) return out;
  const entry = await client.read(bin).catch(() => null);
  if (entry) out.state = matches(entry, launcher) ? 'current' : 'other';
  return out;
}

async function list(launcher = command()) {
  return { launcher, clients: await Promise.all(CLIENTS.map((c) => status(c, launcher))) };
}

function find(id) {
  const client = CLIENTS.find((c) => c.id === id);
  if (!client) fail('INVALID_INPUT', `Unknown agent client "${id}".`, { hint: `Use one of: ${CLIENTS.map((c) => c.id).join(', ')}.` });
  const where = locate(client);
  if (!where.installed) fail('MCP_CLIENT_MISSING', `${client.name} is not installed on this Mac.`);
  return { client, where };
}

function check(out, code, message) {
  if (out && !out.ok) fail(code, message, { details: { output: out.stderr.slice(0, 500) } });
}

async function register(id, launcher = command()) {
  if (!launcher) {
    fail('MCP_NOT_INSTALLED', 'This copy of Turink Toys is not an installed application, so agents could not start it.', {
      hint: 'Register from the Turink Toys application in the Applications folder.',
    });
  }
  const { client, where } = find(id);
  check(await client.write(launcher, where.bin), 'MCP_REGISTER_FAILED', `${client.name} did not accept the registration.`);
  return status(client, launcher, where);
}

// Removes the entry whichever copy of the application it points at. Removing
// one that is not there is not an error, but the clients' tools treat it as
// one, so they are only asked when there is something to remove.
async function unregister(id, launcher = command()) {
  const { client, where } = find(id);
  const before = await status(client, launcher, where);
  if (before.state === 'none') return before;
  check(await client.remove(where.bin), 'MCP_UNREGISTER_FAILED', `${client.name} did not remove the registration.`);
  return { ...before, state: 'none' };
}

module.exports = { CLIENTS, command, list, register, unregister };
