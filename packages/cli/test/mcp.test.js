'use strict';

const test = require('node:test');
const assert = require('node:assert');
const { PassThrough } = require('stream');

const mcp = require('../src/mcp');

// Drives the server the way an agent client does: one JSON-RPC message per
// line in, one reply per request out.
async function exchange(messages) {
  const input = new PassThrough();
  const output = new PassThrough();
  const replies = [];
  let buffered = '';
  output.on('data', (chunk) => {
    buffered += chunk;
    let index;
    while ((index = buffered.indexOf('\n')) !== -1) {
      replies.push(JSON.parse(buffered.slice(0, index)));
      buffered = buffered.slice(index + 1);
    }
  });
  const done = mcp.serve(input, output);
  for (const message of messages) input.write(JSON.stringify({ jsonrpc: '2.0', ...message }) + '\n');
  input.end();
  await done;
  return replies;
}

test('the server introduces itself and lists only the tasks that opt in', async () => {
  const [init, list] = await exchange([
    { id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '0' } } },
    { method: 'notifications/initialized' },
    { id: 2, method: 'tools/list' },
  ]);
  assert.equal(init.id, 1);
  assert.equal(init.result.protocolVersion, '2025-06-18');
  assert.equal(init.result.serverInfo.name, 'turink-toys');
  assert.ok(init.result.capabilities.tools);

  const names = list.result.tools.map((t) => t.name);
  assert.deepEqual(names, ['mail_attachment', 'mail_commit', 'mail_fetch', 'mail_send', 'mail_status']);
  assert.ok(!names.some((n) => /apps|disk|tunnel|setup/.test(n)), 'only tasks that opt in are offered');
  const fetch = list.result.tools.find((t) => t.name === 'mail_fetch');
  assert.equal(fetch.inputSchema.type, 'object');
  assert.equal(fetch.inputSchema.properties.limit.maximum, 100);
  assert.equal(fetch.annotations.readOnlyHint, true);
  const commit = list.result.tools.find((t) => t.name === 'mail_commit');
  assert.deepEqual(commit.inputSchema.required, ['uidValidity', 'uid', 'date']);
  const attachment = list.result.tools.find((t) => t.name === 'mail_attachment');
  assert.deepEqual(attachment.inputSchema.required, ['uid']);
  assert.deepEqual(Object.keys(attachment.inputSchema.properties).sort(), ['index', 'mailbox', 'maxMb', 'name', 'output', 'uid']);
  assert.equal(attachment.annotations.readOnlyHint, false);
});

test('a tool call runs the task and a failure comes back as a tool error', async () => {
  const replies = await exchange([
    { id: 1, method: 'tools/call', params: { name: 'mail_status', arguments: {} } },
    { id: 2, method: 'tools/call', params: { name: 'mail_commit', arguments: { uidValidity: '1', uid: 0, date: 'x' } } },
    { id: 3, method: 'tools/call', params: { name: 'apps_uninstall', arguments: {} } },
    { id: 4, method: 'resources/list' },
  ]);
  const byId = Object.fromEntries(replies.map((r) => [r.id, r]));

  assert.equal(byId[1].result.structuredContent.status, 'ok');
  assert.equal(typeof byId[1].result.structuredContent.result.configured, 'boolean');

  assert.equal(byId[2].result.isError, true);
  assert.equal(JSON.parse(byId[2].result.content[0].text).error.code, 'INVALID_INPUT');

  assert.equal(byId[3].error.code, -32602, 'a task outside the list cannot be reached');
  assert.equal(byId[4].error.code, -32601);
});
