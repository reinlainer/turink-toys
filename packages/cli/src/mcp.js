'use strict';

const readline = require('readline');
const core = require('@turink/core');

// A Model Context Protocol server over standard input and output, so an agent
// client can call tasks as tools. Messages are JSON-RPC 2.0, one per line. Only
// tasks whose manifest opts in with `mcp: true` are offered; each runs through
// the same kernel as the command line.
//
// Entering the mail account is not a task at all: the password is typed by a
// person in the window and never passes through an agent.
const PROTOCOLS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];

const toolName = (id) => id.replace(/[.-]/g, '_');

function schemaOf(task) {
  const properties = {};
  for (const [name, rule] of Object.entries(task.input.properties || {})) {
    const out = { type: rule.type, description: rule.description };
    for (const key of ['default', 'enum', 'minimum', 'maximum', 'items']) {
      if (rule[key] !== undefined) out[key] = rule[key];
    }
    properties[name] = out;
  }
  // A task that needs confirmation answers its first call with the plan and a
  // hash; the agent shows the plan to the person and calls again with it.
  if (task.risk === 'destroy') {
    properties.confirm = {
      type: 'string',
      description: 'Leave out on the first call. After the person approved the plan that call returned, pass its hash here with the same arguments.',
    };
  }
  const schema = { type: 'object', properties };
  if (task.input.required && task.input.required.length > 0) schema.required = task.input.required;
  return schema;
}

function describe(task) {
  return {
    name: toolName(task.id),
    title: task.title,
    description: `${task.summary}. ${task.whenToUse}`,
    inputSchema: schemaOf(task),
    annotations: {
      readOnlyHint: task.risk === 'read',
      destructiveHint: task.risk === 'destroy',
      idempotentHint: task.idempotent,
    },
  };
}

function tools() {
  return core.registry.all().filter((task) => task.mcp);
}

async function call(name, args) {
  const task = tools().find((t) => toolName(t.id) === name);
  if (!task) return { error: { code: -32602, message: `Unknown tool: ${name}` } };
  try {
    const { confirm, ...input } = args || {};
    const outcome = await core.execute.runTask(task.id, input, { source: 'mcp', ephemeral: true, confirm });
    const body = { status: outcome.status, result: outcome.result };
    if (outcome.warnings.length > 0) body.warnings = outcome.warnings;
    return { result: { content: [{ type: 'text', text: JSON.stringify(body) }], structuredContent: body } };
  } catch (err) {
    if (err.code === 'NEEDS_CONFIRM' && err.payload) {
      const body = {
        status: 'needs_confirm',
        plan: err.payload.plan,
        next: 'Show this plan to the person. Only after they approve it, call the same tool again with the same arguments and "confirm" set to plan.hash.',
      };
      return { result: { content: [{ type: 'text', text: JSON.stringify(body) }], structuredContent: body } };
    }
    const error = err instanceof core.errors.TaskError ? err.toJSON() : { code: 'FAILED', message: err.message, retryable: false };
    return { result: { content: [{ type: 'text', text: JSON.stringify({ status: 'error', error }) }], isError: true } };
  }
}

async function handle(message) {
  const { id, method, params } = message;
  switch (method) {
    case 'initialize': {
      const asked = params && params.protocolVersion;
      return {
        result: {
          protocolVersion: PROTOCOLS.includes(asked) ? asked : PROTOCOLS[0],
          capabilities: { tools: {} },
          serverInfo: { name: 'turink-toys', version: require('../package.json').version },
        },
      };
    }
    case 'ping':
      return { result: {} };
    case 'tools/list':
      return { result: { tools: tools().map(describe) } };
    case 'tools/call':
      return call(params && params.name, params && params.arguments);
    default:
      if (id === undefined) return null;
      return { error: { code: -32601, message: `Method not found: ${method}` } };
  }
}

function serve(input = process.stdin, output = process.stdout) {
  const send = (payload) => output.write(JSON.stringify({ jsonrpc: '2.0', ...payload }) + '\n');
  const rl = readline.createInterface({ input, crlfDelay: Infinity });
  const pending = new Set();

  rl.on('line', (line) => {
    if (!line.trim()) return;
    let message;
    try {
      message = JSON.parse(line);
    } catch {
      send({ id: null, error: { code: -32700, message: 'Parse error' } });
      return;
    }
    const job = handle(message).then((reply) => {
      // Notifications get no reply.
      if (reply && message.id !== undefined) send({ id: message.id, ...reply });
    });
    pending.add(job);
    job.finally(() => pending.delete(job));
  });

  return new Promise((resolve) => {
    rl.on('close', async () => {
      await Promise.allSettled([...pending]);
      resolve();
    });
  });
}

module.exports = { serve, handle, tools };
