'use strict';

const { test, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { tempDir } = require('./temp');
const clients = require('../src/tasks/mcp/clients');

// Each test gets its own home folder and stand-ins for the agents' command
// line tools, which log what they were asked and answer from files the test
// writes, so nothing on the machine running the tests is read or changed. The
// launcher of the installed application is passed in.

const LAUNCHER = '/Applications/Turink Toys.app/Contents/Resources/app/packages/cli/bin/turink-toys';
const saved = { HOME: process.env.HOME, PATH: process.env.PATH };
let home;
let log;

function fake(name, body) {
  const file = path.join(home, 'fake-bin', name);
  fs.writeFileSync(file, `#!/bin/sh\necho "${name} $*" >> "${log}"\n${body}\n`, { mode: 0o755 });
}

beforeEach(() => {
  home = tempDir('turink-mcp-');
  log = path.join(home, 'calls.log');
  fs.mkdirSync(path.join(home, 'fake-bin'));
  fs.writeFileSync(log, '');
  fake('claude', 'exit 0');
  fake('codex', `[ "$2" = get ] && { [ -f "${home}/codex.json" ] && cat "${home}/codex.json" || exit 1; }\nexit 0`);
  fake('agy', `[ "$2" = list ] && cat "${home}/agy.txt" 2>/dev/null\nexit 0`);
  process.env.HOME = home;
  process.env.PATH = `${path.join(home, 'fake-bin')}:/usr/bin:/bin`;
});

afterEach(() => {
  process.env.HOME = saved.HOME;
  process.env.PATH = saved.PATH;
});

const desktopFile = () => path.join(home, 'Library', 'Application Support', 'Claude', 'claude_desktop_config.json');
const calls = () => fs.readFileSync(log, 'utf8').trim().split('\n').filter(Boolean);
const stateOf = (result, id) => result.clients.find((c) => c.id === id).state;

test('nothing registered anywhere', async () => {
  const result = await clients.list(LAUNCHER);
  assert.strictEqual(result.launcher, LAUNCHER);
  for (const id of ['claude-code', 'codex', 'antigravity']) assert.strictEqual(stateOf(result, id), 'none');
});

test('Claude Desktop: the entry is added and every other setting kept', async () => {
  fs.mkdirSync(path.dirname(desktopFile()), { recursive: true });
  fs.writeFileSync(desktopFile(), JSON.stringify({ preferences: { a: 1 }, mcpServers: { other: { command: '/x' } } }));
  const result = await clients.register('claude-desktop', LAUNCHER);
  assert.strictEqual(result.state, 'current');
  assert.strictEqual(result.restart, true);
  const config = JSON.parse(fs.readFileSync(desktopFile(), 'utf8'));
  assert.deepStrictEqual(config.preferences, { a: 1 });
  assert.deepStrictEqual(config.mcpServers.other, { command: '/x' });
  assert.deepStrictEqual(config.mcpServers['turink-toys'], { command: LAUNCHER, args: ['mcp'] });
});

test('Claude Desktop: a file that is not JSON is left alone', async () => {
  fs.mkdirSync(path.dirname(desktopFile()), { recursive: true });
  fs.writeFileSync(desktopFile(), '{ broken');
  await assert.rejects(clients.register('claude-desktop', LAUNCHER), { code: 'MCP_CLIENT_CONFIG_BROKEN' });
  assert.strictEqual(fs.readFileSync(desktopFile(), 'utf8'), '{ broken');
});

test('Claude Code: another copy is reported and replaced', async () => {
  const other = { mcpServers: { 'turink-toys': { command: '/Applications/Turink Toys-dev.app/x', args: ['mcp'] } } };
  fs.writeFileSync(path.join(home, '.claude.json'), JSON.stringify(other));
  assert.strictEqual(stateOf(await clients.list(LAUNCHER), 'claude-code'), 'other');
  fs.writeFileSync(log, '');
  await clients.register('claude-code', LAUNCHER);
  assert.deepStrictEqual(calls().filter((line) => line.startsWith('claude ')), [
    'claude mcp remove --scope user turink-toys',
    `claude mcp add --scope user turink-toys -- ${LAUNCHER} mcp`,
  ]);
});

test('Codex and Antigravity: registration is read back and added through their commands', async () => {
  fs.writeFileSync(path.join(home, 'codex.json'), JSON.stringify({ transport: { command: LAUNCHER, args: ['mcp'] } }));
  fs.writeFileSync(path.join(home, 'agy.txt'), `NAME  TYPE  STATUS  COMMAND/URL\nturink-toys  stdio  enabled  ${LAUNCHER} mcp\n`);
  const result = await clients.list(LAUNCHER);
  assert.strictEqual(stateOf(result, 'codex'), 'current');
  assert.strictEqual(stateOf(result, 'antigravity'), 'current');
  fs.writeFileSync(log, '');
  await clients.register('codex', LAUNCHER);
  await clients.register('antigravity', LAUNCHER);
  const added = calls().filter((line) => / mcp add /.test(line));
  assert.deepStrictEqual(added, [`codex mcp add turink-toys -- ${LAUNCHER} mcp`, `agy mcp add turink-toys ${LAUNCHER} mcp`]);
});

test('a client that is not installed cannot be registered', async () => {
  fs.rmSync(path.join(home, 'fake-bin', 'agy'));
  const result = await clients.list(LAUNCHER);
  assert.strictEqual(result.clients.find((c) => c.id === 'antigravity').installed, false);
  await assert.rejects(clients.register('antigravity', LAUNCHER), { code: 'MCP_CLIENT_MISSING' });
});

test('outside the installed application nothing is registered', async () => {
  await assert.rejects(clients.register('claude-code', null), { code: 'MCP_NOT_INSTALLED' });
  assert.deepStrictEqual(calls(), []);
});

test('Claude Desktop: removing takes out only this entry and an empty list', async () => {
  fs.mkdirSync(path.dirname(desktopFile()), { recursive: true });
  fs.writeFileSync(desktopFile(), JSON.stringify({ preferences: { a: 1 } }));
  await clients.register('claude-desktop', LAUNCHER);
  const result = await clients.unregister('claude-desktop', LAUNCHER);
  assert.strictEqual(result.state, 'none');
  assert.deepStrictEqual(JSON.parse(fs.readFileSync(desktopFile(), 'utf8')), { preferences: { a: 1 } });

  fs.writeFileSync(desktopFile(), JSON.stringify({ mcpServers: { other: { command: '/x' }, 'turink-toys': { command: '/y' } } }));
  await clients.unregister('claude-desktop', LAUNCHER);
  assert.deepStrictEqual(JSON.parse(fs.readFileSync(desktopFile(), 'utf8')), { mcpServers: { other: { command: '/x' } } });
});

test('the others are removed through their commands, and only when registered', async () => {
  fs.writeFileSync(path.join(home, '.claude.json'), JSON.stringify({ mcpServers: { 'turink-toys': { command: '/old', args: ['mcp'] } } }));
  fs.writeFileSync(path.join(home, 'codex.json'), JSON.stringify({ transport: { command: LAUNCHER, args: ['mcp'] } }));
  await clients.unregister('claude-code', LAUNCHER);
  await clients.unregister('codex', LAUNCHER);
  await clients.unregister('antigravity', LAUNCHER);
  const removed = calls().filter((line) => / mcp remove /.test(line));
  assert.deepStrictEqual(removed, ['claude mcp remove --scope user turink-toys', 'codex mcp remove turink-toys']);
});
