'use strict';

const { defineTask } = require('../../kernel/manifest');
const { register } = require('../../kernel/registry');
const { fail } = require('../../kernel/errors');
const { isRoot } = require('../../kernel/privilege');
const pmset = require('./pmset');
const lidAccess = require('./lid-access');
const { row } = require('../../kernel/present');

const DEFAULT_RESTORE_MINUTES = 120;

// Leaving sleep suppressed and then closing the laptop into a bag lets it run
// hot with no airflow. The timed restore is therefore part of enabling the
// setting rather than an option, and it is in place before sleep is switched
// off so it cannot be skipped.
//
// Root switches pmset itself and schedules the one-off restore daemon. Anyone
// else needs the access power.lid-access grants once; the switch then goes
// through sudo without a password and the restore time is written to the file
// the watch daemon installed with that access reads.

register(
  defineTask({
    id: 'power.lid',
    title: 'Lid close behaviour',
    summary: 'Choose whether closing the lid puts the machine to sleep',
    whenToUse:
      'Keeping a long job running with the lid closed. Applies the same way on the power adapter and on battery. Needs administrator rights: run it with sudo, or grant power.lid-access once, after which it runs without sudo and an agent can use it. power.status reports whether that access is in place.',
    risk: 'mutate',
    cost: 'instant',
    idempotent: true,
    errors: ['NEEDS_PRIVILEGE', 'LOCKED'],
    input: {
      type: 'object',
      properties: {
        sleep: {
          label: 'When the lid closes',
          type: 'string',
          enum: ['on', 'off'],
          default: 'on',
          description: 'Set to off to keep running while the lid is closed.',
        },
        minutes: {
          label: 'Restore after',
          type: 'integer',
          minimum: 1,
          maximum: 1440,
          default: DEFAULT_RESTORE_MINUTES,
          description: 'How long before sleep is restored automatically.',
        },
      },
    },
    output: {
      type: 'object',
      properties: {
        lidSleepDisabled: { type: 'boolean', description: 'State after the change.' },
        restoreAt: { type: 'string', description: 'When sleep returns automatically.' },
      },
    },
    examples: [
      {
        description: 'Keep running with the lid closed for three hours, once power.lid-access is granted',
        command: 'turink-toys power.lid --sleep off --minutes 180',
      },
      {
        description: 'Restore normal behaviour now',
        command: 'turink-toys power.lid --sleep on',
      },
      {
        description: 'The same without that access',
        command: 'sudo turink-toys power.lid --sleep off --minutes 180',
      },
    ],
    present(result, t) {
      return {
        rows: [
          row(
            t('result.lidCloses', 'Closing the lid'),
            result.lidSleepDisabled
              ? t('result.lidStaysAwake', 'Stays awake')
              : t('result.lidSleeps', 'Sleeps'),
            result.lidSleepDisabled ? 'warn' : 'good'
          ),
          result.restoreAt
            ? row(t('result.restoresAt', 'Sleep returns at'), new Date(result.restoreAt).toLocaleString())
            : null,
        ].filter(Boolean),
        notes: [
          result.lidSleepDisabled
            ? t('result.lidWarning', 'The machine now stays awake with the lid closed. Do not put it in a bag before sleep is restored.')
            : null,
        ],
      };
    },

    async execute(run, input) {
      const disable = input.sleep === 'off';
      const root = isRoot();
      if (!root && lidAccess.state() !== 'granted') {
        fail('NEEDS_PRIVILEGE', `${disable ? 'Suppressing' : 'Restoring'} lid sleep requires administrator rights.`, {
          hint: 'Run it with sudo, or allow it once with "sudo turink-toys power.lid-access --action grant" and run it without sudo from then on.',
          retryable: false,
        });
      }

      const before = await pmset.readSettings();
      if (before.lidSleepDisabled === disable) {
        run.info('The setting already holds the requested value.');
      }

      // A change made as root leaves the one-off daemon as the only restore, so
      // an earlier time left in a watch file cannot cut it short.
      if (root) lidAccess.clearAllRestores();
      const restoreAt = disable ? new Date(Date.now() + input.minutes * 60000).toISOString() : null;
      if (disable && !root) lidAccess.writeRestore(restoreAt);

      let applied;
      try {
        applied = await pmset.setLidSleepDisabled(disable, { withoutPassword: !root });
      } catch (err) {
        if (disable && !root) lidAccess.clearRestore();
        throw err;
      }
      if (!applied) {
        if (disable && !root) lidAccess.clearRestore();
        // disablesleep is undocumented, so a silent no-op is a real possibility
        // and has to surface rather than be reported as success.
        fail('FAILED', 'pmset accepted the change but the setting did not take effect.', {
          hint: 'Check "pmset -g" for SleepDisabled. This setting is undocumented and may have changed in this macOS release.',
        });
      }

      if (root && disable) {
        try {
          await pmset.scheduleRestore(restoreAt);
        } catch (err) {
          // Without the restore the machine would stay awake indefinitely with
          // the lid shut, so the setting is undone rather than left on.
          await pmset.setLidSleepDisabled(false);
          fail('FAILED', `The automatic restore could not be scheduled, so lid sleep was turned back on. ${String(err.stderr || err.message).trim()}`, {
            hint: `Try again. If it keeps failing, check "sudo launchctl print system/${pmset.DAEMON_LABEL}".`,
          });
        }
      } else if (root) {
        await pmset.cancelRestore();
      } else if (!disable) {
        // A one-off daemon left by an earlier change as root cannot be removed
        // without root. It only turns sleep back on, which is already the case.
        lidAccess.clearRestore();
      }

      const pending = disable ? lidAccess.pendingRestore() : null;
      if (pending) run.info(`Sleep returns automatically at ${pending}`);

      return {
        lidSleepDisabled: disable,
        restoreAt: pending,
        restoreScheduled: Boolean(pending),
        withoutPassword: !root,
        warning: disable
          ? 'The machine now stays awake with the lid closed. Do not put it in a bag before sleep is restored.'
          : null,
      };
    },
  })
);
