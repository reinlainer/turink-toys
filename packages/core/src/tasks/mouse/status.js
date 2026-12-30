'use strict';

const { defineTask } = require('../../kernel/manifest');
const { register } = require('../../kernel/registry');
const mouse = require('./helper');
const { presentStatus } = require('./present');

register(
  defineTask({
    id: 'mouse.status',
    title: 'Mouse wheel status',
    summary: 'Report whether wheel reversal and wheel button capture are on',
    whenToUse:
      'Checking whether wheel reversal or wheel button capture is on and whether its helper is running or still waiting for its permission in System Settings. Reads state only.',
    risk: 'read',
    cost: 'instant',
    idempotent: true,
    errors: [],
    input: { type: 'object', properties: {} },
    output: {
      type: 'object',
      properties: {
        reversing: { type: 'boolean', description: 'Whether wheel reversal is turned on.' },
        helper: {
          type: 'string',
          description: 'off, stopped, starting, needs-permission or active. Only active means the wheel is being reversed.',
        },
        capture: {
          type: 'object',
          description: 'Holding the wheel button to take a screenshot: { on, helper }, with helper as above or shortcut-off when macOS has the screenshot shortcut turned off.',
        },
      },
    },
    examples: [{ description: 'Read the current state', command: 'turink-toys mouse.status --json' }],
    present: presentStatus,

    async execute() {
      const { reverse, capture, pid } = await mouse.status();
      return { reversing: reverse.on, helper: reverse.helper, pid, capture };
    },
  })
);
