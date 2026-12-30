'use strict';

const { defineTask } = require('../../kernel/manifest');
const { register } = require('../../kernel/registry');
const mouse = require('./helper');
const { presentWheel } = require('./present');

register(
  defineTask({
    id: 'mouse.reverse',
    title: 'Reverse mouse wheel',
    summary: 'Reverse the scroll direction of mouse wheels and leave the trackpad as it is',
    whenToUse:
      'Using a wheel mouse in the opposite direction to the trackpad, since the system natural scrolling setting changes both. Applies to every mouse whose wheel moves in notches; the trackpad and Magic Mouse are not affected. A mouse already reversed by its own software is reversed twice, so turn one of them off. The first time, the System & App Protection Override permission (Accessibility in earlier versions of macOS) must be granted in System Settings, which an agent cannot do.',
    risk: 'mutate',
    cost: 'instant',
    idempotent: true,
    errors: ['HELPER_MISSING', 'LOCKED'],
    input: {
      type: 'object',
      properties: {
        off: {
          label: 'Turn off',
          type: 'boolean',
          default: false,
          description: 'Stop reversing and return the wheel to the system setting.',
        },
      },
    },
    output: {
      type: 'object',
      properties: {
        reversing: { type: 'boolean', description: 'Whether wheel reversal is turned on.' },
        helper: {
          type: 'string',
          description: 'off, stopped, starting, needs-permission or active. Only active means the wheel is being reversed.',
        },
        replaced: { type: 'boolean', description: 'Whether a newer helper replaced the installed one. The permission carries over only when both are signed with the same certificate.' },
      },
    },
    examples: [
      { description: 'Reverse the mouse wheel', command: 'turink-toys mouse.reverse' },
      { description: 'Return to the system direction', command: 'turink-toys mouse.reverse --off' },
    ],
    present: presentWheel,

    async execute(run, input) {
      const { on: reversing, changed, ...result } = await mouse.set('reverse', !input.off);
      if (input.off) run.info(changed ? 'Wheel reversal turned off.' : 'Wheel reversal was already off.');
      else run.info(`Wheel reversal on; helper ${result.helper}.`);
      return { reversing, ...result };
    },
  })
);
