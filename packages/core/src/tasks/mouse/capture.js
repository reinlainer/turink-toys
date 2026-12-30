'use strict';

const { defineTask } = require('../../kernel/manifest');
const { register } = require('../../kernel/registry');
const mouse = require('./helper');
const { presentCapture } = require('./present');

register(
  defineTask({
    id: 'mouse.capture',
    title: 'Capture with the wheel button',
    summary: 'Hold the wheel button to copy a screenshot of a selected area to the clipboard',
    whenToUse:
      'Taking screenshots with a mouse that has no spare buttons. Holding the wheel button still starts the macOS area screenshot, and the picture goes to the clipboard; a short press stays a wheel click, and dragging with it is unchanged. The first time, the System & App Protection Override permission (Accessibility in earlier versions of macOS) must be granted in System Settings, which an agent cannot do.',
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
          description: 'Stop capturing and return the wheel button to a plain click.',
        },
      },
    },
    output: {
      type: 'object',
      properties: {
        capturing: { type: 'boolean', description: 'Whether wheel button capture is turned on.' },
        helper: {
          type: 'string',
          description: 'off, stopped, starting, needs-permission, shortcut-off or active. Only active means holding the button takes a screenshot.',
        },
        replaced: { type: 'boolean', description: 'Whether a newer helper replaced the installed one. The permission carries over only when both are signed with the same certificate.' },
      },
    },
    examples: [
      { description: 'Capture by holding the wheel button', command: 'turink-toys mouse.capture' },
      { description: 'Return to a plain wheel click', command: 'turink-toys mouse.capture --off' },
    ],
    present: presentCapture,

    async execute(run, input) {
      const { on: capturing, changed, ...result } = await mouse.set('capture', !input.off);
      if (input.off) run.info(changed ? 'Wheel button capture turned off.' : 'Wheel button capture was already off.');
      else run.info(`Wheel button capture on; helper ${result.helper}.`);
      return { capturing, ...result };
    },
  })
);
