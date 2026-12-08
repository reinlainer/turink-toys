'use strict';

const { defineTask } = require('../../kernel/manifest');
const { register } = require('../../kernel/registry');
const { row } = require('../../kernel/present');
const clients = require('./clients');

const IDS = clients.CLIENTS.map((c) => c.id);

function stateRow(client, t) {
  let text = t('result.mcpNone', 'Not registered');
  if (!client.installed) text = t('result.mcpMissing', 'Not installed');
  else if (client.state === 'current') text = t('result.mcpCurrent', 'Registered');
  else if (client.state === 'other') text = t('result.mcpOther', 'Registered with another copy of Turink Toys');
  return row(client.name, text, client.state === 'current' ? 'good' : null);
}

register(
  defineTask({
    id: 'mcp.clients',
    title: 'MCP registration status',
    summary: 'Show which agent clients have Turink Toys registered as an MCP server',
    whenToUse:
      'Checking which of Claude Desktop, Claude Code, Codex and Antigravity are installed on this Mac and whether each one already starts this copy of Turink Toys as an MCP server.',
    risk: 'read',
    cost: 'cheap',
    idempotent: true,
    errors: [],
    input: { type: 'object', properties: {} },
    output: {
      type: 'object',
      properties: {
        launcher: { type: ['string', 'null'], description: 'The command agents are given, or null outside the installed application.' },
        clients: {
          type: 'array',
          description: 'id, name, installed, and state: none, current (this copy) or other (another copy).',
        },
      },
    },
    examples: [{ description: 'See where Turink Toys is registered', command: 'turink-toys mcp.clients' }],
    present(result, t) {
      return { rows: result.clients.map((c) => stateRow(c, t)) };
    },
    async execute() {
      return clients.list();
    },
  })
);

// Adding and removing differ only in wording and in the call they make, so
// both are defined from one description.
function changeTask({ id, title, summary, whenToUse, errors, verb, after, example, change }) {
  return defineTask({
    id,
    title,
    summary,
    whenToUse,
    risk: 'mutate',
    cost: 'cheap',
    idempotent: true,
    errors: ['INVALID_INPUT', 'MCP_CLIENT_MISSING', 'MCP_CLIENT_CONFIG_BROKEN', ...errors],
    input: {
      type: 'object',
      required: ['client'],
      properties: {
        client: {
          label: 'Agent',
          type: 'string',
          enum: IDS,
          positional: true,
          description: `The agent client to ${verb}: ${IDS.join(', ')}.`,
        },
      },
    },
    output: {
      type: 'object',
      properties: {
        id: { type: 'string' },
        name: { type: 'string' },
        state: { type: 'string', description: `${after} once done.` },
        restart: { type: 'boolean', description: 'True when the client has to be restarted for the change to take effect.' },
      },
    },
    examples: [example],
    present(result, t) {
      const rows = [stateRow(result, t)];
      if (result.restart) rows.push(row(t('result.mcpNext', 'Next'), t('result.mcpRestart', 'Restart {name} to apply it.', { name: result.name })));
      return { rows };
    },
    async execute(run, input) {
      return change(input.client);
    },
  });
}

register(
  changeTask({
    id: 'mcp.register',
    title: 'Register with an agent',
    summary: 'Add Turink Toys to an agent client as an MCP server',
    whenToUse:
      'Making Turink Toys available to an agent client on this Mac. An earlier registration under the same name, such as one pointing at another copy of the application, is replaced. Claude Desktop reads the setting when it starts, so it has to be restarted.',
    errors: ['MCP_NOT_INSTALLED', 'MCP_REGISTER_FAILED'],
    verb: 'register with',
    after: 'current',
    example: { description: 'Register with Claude Desktop', command: 'turink-toys mcp.register claude-desktop' },
    change: (client) => clients.register(client),
  })
);

register(
  changeTask({
    id: 'mcp.unregister',
    title: 'Remove from an agent',
    summary: 'Remove Turink Toys from an agent client',
    whenToUse:
      'Stopping an agent client on this Mac from using Turink Toys. The entry is removed whichever copy of the application it points at. Claude Desktop reads the setting when it starts, so it has to be restarted.',
    errors: ['MCP_UNREGISTER_FAILED'],
    verb: 'remove it from',
    after: 'none',
    example: { description: 'Remove it from Codex', command: 'turink-toys mcp.unregister codex' },
    change: (client) => clients.unregister(client),
  })
);
