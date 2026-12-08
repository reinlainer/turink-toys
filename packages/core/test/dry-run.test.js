'use strict';

const test = require('node:test');
const assert = require('node:assert');

require('../src/index');
const { defineTask } = require('../src/kernel/manifest');
const { register } = require('../src/kernel/registry');
const { runTask } = require('../src/kernel/execute');

// A dry run must never execute, whatever the task looks like. Tasks are
// defined here so the check does not depend on what any real task touches.

let executed = [];

register(
  defineTask({
    id: 'drytest.mutate',
    title: 'Dry-run test without a plan',
    summary: 'Changes something and has no plan',
    whenToUse: 'Only in tests.',
    risk: 'mutate',
    cost: 'instant',
    private: true,
    input: { type: 'object', properties: { value: { type: 'integer', label: 'Value', description: 'Any number.' } } },
    async execute(run, input) {
      executed.push(['mutate', input.value]);
      return { done: true };
    },
  })
);

register(
  defineTask({
    id: 'drytest.destroy',
    title: 'Dry-run test with a plan',
    summary: 'Destroys something and has a plan',
    whenToUse: 'Only in tests.',
    risk: 'destroy',
    cost: 'instant',
    private: true,
    input: { type: 'object', properties: {} },
    async plan() {
      return { items: [{ path: '/nowhere' }], summary: '1 item' };
    },
    async execute() {
      executed.push(['destroy']);
      return { done: true };
    },
  })
);

test('a dry run of a task without a plan does not execute it and returns the checked input', async () => {
  executed = [];
  const outcome = await runTask('drytest.mutate', { value: '7' }, { dryRun: true, ephemeral: true });
  assert.deepEqual(executed, []);
  assert.deepEqual(outcome.result, { dryRun: true, plan: null, input: { value: 7 } });
});

test('a dry run still refuses input the task would refuse', async () => {
  await assert.rejects(runTask('drytest.mutate', { value: 'x' }, { dryRun: true, ephemeral: true }), (err) => err.code === 'INVALID_INPUT');
});

test('a dry run of a destructive task shows the plan without asking for confirmation or executing', async () => {
  executed = [];
  const outcome = await runTask('drytest.destroy', {}, { dryRun: true, ephemeral: true });
  assert.deepEqual(executed, []);
  assert.equal(outcome.result.dryRun, true);
  assert.equal(outcome.result.plan.summary, '1 item');
  assert.match(outcome.result.plan.hash, /^sha256:/);

  // Without the dry run the same call still stops for confirmation.
  await assert.rejects(runTask('drytest.destroy', {}, { ephemeral: true }), (err) => err.code === 'NEEDS_CONFIRM');
  assert.deepEqual(executed, []);
});
