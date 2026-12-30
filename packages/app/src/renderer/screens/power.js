'use strict';

// The current power state and the two ways of changing it. Keeping the Mac
// awake with the lid open needs no rights; with the lid closed it changes a
// system setting. That goes through the macOS administrator prompt until the
// person allows switching it without the password, once, under that prompt.

(function () {
  const screens = (window.TurinkScreens = window.TurinkScreens || []);

  const { points, switchInput, settingHead, activeMark } = window.TurinkDom;
  const time = window.TurinkStayAwakeTime;
  // Hours marked on the slider and named above it, after the shortest length.
  const MARKS = [6, 12, 18, 24];
  // Kept for next time: each slider's last setting, one per card, and that
  // someone chose to keep entering the password, so it is not offered again on
  // every switch. An end time that was typed is not kept, since it belongs to
  // that day.
  const local = window.TurinkPrefs('power');
  const lastLength = (card) => time.remembered(local.get(`length.${card}`));

  screens.push({
    id: 'power',
    icon: 'power',
    tasks: ['power.status', 'power.keep-awake', 'power.lid', 'power.lid-access'],

    mount(root, ctx) {
      const { el, icon, s, format } = ctx;
      const t = () => s().power;
      const state = { status: null };

      root.appendChild(ctx.header(s().nav.power, t().subtitle));
      const tiles = el('section', 'tiles');
      const keepCard = el('section', 'card setting-card');
      const lidCard = el('section', 'card setting-card');
      root.append(tiles, keepCard, lidCard);

      const duration = (total) => {
        const hours = Math.floor(total / 60);
        const minutes = total % 60;
        if (hours === 0) return format(t().minutes, { minutes });
        return format(minutes === 0 ? t().hours : t().hoursMinutes, { hours, minutes });
      };
      const clock = (at) => {
        const { afternoon, hour, minute } = time.clockParts(at);
        const shown = format(t().clockForm, { period: afternoon ? t().pm : t().am, time: `${hour}:${minute}` });
        return time.isLaterDay(at, Date.now()) ? format(t().tomorrowAt, { time: shown }) : shown;
      };

      // The sleep and display values belong to the power source in use, and a
      // laptop keeps different ones on the adapter and on battery.
      const sourceNote = (st) =>
        st.powerSource === 'ac' ? t().sourceAdapter : st.powerSource === 'battery' ? t().sourceBattery : null;

      // Mirrors power.status: no sleep timer means never, and one at or below
      // the display timer means the Mac sleeps when the display turns off.
      function autoSleep(st) {
        if (!st.systemSleepMinutes) return t().autoSleepNever;
        if (st.displaySleepMinutes && st.systemSleepMinutes <= st.displaySleepMinutes) return t().autoSleepWithDisplay;
        return format(t().autoSleepAfter, { minutes: st.systemSleepMinutes });
      }

      async function refresh() {
        const outcome = await ctx.peek('power.status');
        if (outcome.ok) state.status = outcome.result;
        render();
      }

      // A setting this app does not change itself can link to where macOS keeps it.
      function tile(iconName, label, value, note, tone, link) {
        const node = el('div', 'tile' + (tone ? ` ${tone}` : ''));
        node.appendChild(icon(iconName, 'tile-icon'));
        if (link) {
          const button = el('button', 'icon-button tile-link');
          button.title = link.label;
          button.setAttribute('aria-label', link.label);
          button.appendChild(icon('arrow-up-right', null, 15));
          button.addEventListener('click', link.open);
          node.appendChild(button);
        }
        node.appendChild(el('span', 'tile-label', label));
        node.appendChild(el('span', 'tile-value', value));
        if (note) node.appendChild(el('span', 'tile-note', note));
        return node;
      }

      function renderTiles() {
        tiles.textContent = '';
        const st = state.status;
        if (!st) return;
        tiles.appendChild(
          tile(
            'lid',
            t().lidState,
            st.lidSleepDisabled ? t().lidAwake : t().lidSleeps,
            st.lidSleepDisabled && st.lidRestoreAt ? format(t().lidRestoreScheduled, { time: clock(st.lidRestoreAt) }) : null,
            st.lidSleepDisabled ? 'on' : null
          )
        );
        tiles.appendChild(
          tile(
            'moon',
            t().idleState,
            st.keepAwake.active ? t().idlePrevented : t().idleNormal,
            st.keepAwake.active ? format(t().idleLeft, { duration: duration(st.keepAwake.minutesLeft) }) : format(t().autoSleep, { value: autoSleep(st) }),
            st.keepAwake.active ? 'on' : null
          )
        );
        tiles.appendChild(
          tile(
            'display',
            t().displayState,
            st.displaySleepMinutes ? format(t().minutes, { minutes: st.displaySleepMinutes }) : t().displayNever,
            sourceNote(st),
            null,
            { label: t().displaySettings, open: () => window.turink.openSettings('display') }
          )
        );
      }

      // The slider and the end time show one choice in two ways, so setting
      // either moves the other. The nodes are made once and kept, because
      // rebuilding them would end a drag or drop what is being typed.
      function timePicker(card, title) {
        let choice = time.forMinutes(lastLength(card));

        const node = el('div', 'time-picker');
        const length = el('output', 'time-length');

        const range = el('input');
        range.type = 'range';
        range.min = String(time.STEP);
        range.max = String(time.MAX);
        range.step = String(time.STEP);
        range.setAttribute('aria-label', `${title}: ${t().duration}`);

        const place = (minutes) => String((minutes - time.STEP) / (time.MAX - time.STEP));
        const scale = el('div', 'time-scale');
        scale.setAttribute('aria-hidden', 'true');
        const slider = el('div', 'time-slider');
        for (const minutes of [time.STEP, ...MARKS.map((hours) => hours * 60)]) {
          const label = el('span', null, duration(minutes));
          label.style.setProperty('--at', place(minutes));
          scale.appendChild(label);
          if (minutes === time.STEP || minutes === time.MAX) continue;
          const notch = el('i');
          notch.style.setProperty('--at', place(minutes));
          slider.appendChild(notch);
        }
        slider.appendChild(range);

        const day = el('span', 'time-day');
        const endLabel = el('div', 'time-label end');
        endLabel.append(el('span', null, t().endTime), day);
        const field = (part, max) => {
          const input = el('input');
          input.type = 'text';
          input.inputMode = 'numeric';
          input.maxLength = 2;
          input.setAttribute('aria-label', `${title}: ${t().endTime} (${part})`);
          return { input, max, edited: false };
        };
        const hour = field(t().hourField, 23);
        const minute = field(t().minuteField, 59);
        const period = el('select');
        period.setAttribute('aria-label', `${title}: ${t().endTime} (${t().am}/${t().pm})`);
        for (const [value, label] of [['am', t().am], ['pm', t().pm]]) {
          const option = el('option', null, label);
          option.value = value;
          period.appendChild(option);
        }
        const end = el('div', 'time-end');
        end.append(hour.input, el('span', null, ':'), minute.input);
        if (t().clockForm.startsWith('{period}')) end.prepend(period);
        else end.append(period);

        node.append(el('div', 'time-label', t().duration), scale, endLabel, length, slider, end);

        // A field being typed in is left alone until its number is taken.
        function sync() {
          const now = Date.now();
          choice = time.settle(choice, now, lastLength(card));
          const minutes = time.minutesFrom(choice, now);
          const ends = time.endOf(choice, now);
          length.textContent = duration(minutes);
          range.value = String(minutes);
          // Read back from the slider, which rounds a typed end time to a step, so
          // the filled part always ends at the thumb.
          slider.style.setProperty('--at', place(Number(range.value)));
          range.setAttribute('aria-valuetext', duration(minutes));
          day.textContent = time.isLaterDay(ends, now) ? t().tomorrow : t().today;
          const shown = time.clockParts(ends);
          // While a new hour is being typed the half of the day it will be read
          // with must not change under it.
          if (!hour.edited) {
            period.value = shown.afternoon ? 'pm' : 'am';
            if (hour.input.value !== shown.hour) hour.input.value = shown.hour;
          }
          if (!minute.edited && minute.input.value !== shown.minute) minute.input.value = shown.minute;
        }

        // Takes what is in the fields as the end time. A number no clock shows
        // is dropped, and the field returns to the time in effect.
        function take(part) {
          if (!part.edited) return;
          part.edited = false;
          takeEnd(time.hourOfDay(hour.input.value, period.value === 'pm'));
        }

        function takeEnd(hours) {
          const typed = time.untilClock(hours, time.fieldValue(minute.input.value, 59), Date.now());
          if (typed) choice = typed;
          sync();
        }

        period.addEventListener('change', () => takeEnd(time.hourOfDay(hour.input.value, period.value === 'pm')));

        range.addEventListener('input', () => {
          choice = time.forMinutes(Number(range.value));
          sync();
        });
        // Fires once a drag ends, or after each arrow key.
        range.addEventListener('change', () => local.set(`length.${card}`, Number(range.value)));

        // Typing 1830 fills the whole time: a finished hour moves on to the minute.
        for (const part of [hour, minute]) {
          const { input, max } = part;
          input.addEventListener('focus', () => input.select());
          input.addEventListener('mouseup', (event) => event.preventDefault());
          input.addEventListener('blur', () => take(part));
          input.addEventListener('input', () => {
            input.value = input.value.replace(/\D/g, '');
            part.edited = true;
            if (!time.fieldComplete(input.value, max)) return;
            const known = time.fieldValue(input.value, max) !== null;
            take(part);
            if (known && part === hour) minute.input.focus();
            else input.select();
          });
          input.addEventListener('keydown', (event) => {
            if (event.key === 'Enter') {
              take(part);
              input.select();
            } else if (event.key === ':' && part === hour) {
              event.preventDefault();
              minute.input.focus();
            } else if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
              event.preventDefault();
              const step = event.key === 'ArrowUp' ? 1 : -1;
              take(part);
              if (part === hour) {
                takeEnd((time.hourOfDay(input.value, period.value === 'pm') + step + 24) % 24);
              } else {
                input.value = String((Number(input.value) + step + 60) % 60);
                part.edited = true;
                take(part);
              }
              input.select();
            }
          });
        }

        sync();
        return { node, sync, minutes: () => time.minutesFrom(time.settle(choice, Date.now(), lastLength(card)), Date.now()) };
      }

      // What allowing the switch without a password does, shown before the
      // administrator prompt that sets it up.
      const accessScope = () => points(t().lidAccessScope, 'access-scope');

      async function grantAccess() {
        const outcome = await ctx.runElevated('power.lid-access', { action: 'grant' }, t().lidAccessLabel);
        if (outcome.ok) local.set('lidAccessDeclined', false);
        return outcome.ok;
      }

      // Switches the lid setting. Without the access the first switch asks
      // whether to set it up, so the one password prompt covers both. The input
      // is read last, so an end time still holds after the question is answered.
      async function switchLid(inputNow) {
        const st = state.status || {};
        if (st.lidAccess !== 'granted' && !local.get('lidAccessDeclined', false)) {
          const body = el('div');
          body.appendChild(accessScope());
          const remember = el('label', 'check');
          const box = document.createElement('input');
          box.type = 'checkbox';
          box.checked = true;
          remember.append(box, el('span', null, t().lidAccessRemember));
          body.appendChild(remember);
          const ok = await ctx.sheet.open({
            title: t().lidAccessAskTitle,
            message: t().lidAccessAskBody,
            body,
            accept: t().lidAccessContinue,
          });
          if (!ok) return refresh();
          if (box.checked) {
            if (!(await grantAccess())) return refresh();
          } else {
            local.set('lidAccessDeclined', true);
          }
        }
        await ctx.runElevated('power.lid', inputNow(), t().lidLabel);
        return refresh();
      }

      // The line under the lid card that says whether switching asks for the
      // password, with the way to change that.
      function accessLine(access) {
        const line = el('div', 'setting-access');
        line.appendChild(
          el('span', access === 'broken' ? 'warn-text' : 'muted', access === 'granted' ? t().lidAccessOn : access === 'broken' ? t().lidAccessBroken : t().lidAccessOff)
        );
        const action = el('button', 'text-button', access === 'granted' ? t().lidAccessRevoke : access === 'broken' ? t().lidAccessRepair : t().lidAccessGrant);
        action.addEventListener('click', async () => {
          if (access === 'granted') {
            const ok = await ctx.sheet.open({
              title: t().lidAccessRevokeTitle,
              message: t().lidAccessRevokeBody,
              accept: t().lidAccessRevokeOk,
            });
            if (!ok) return;
            action.disabled = true;
            drawn.delete(lidCard);
            await ctx.runElevated('power.lid-access', { action: 'revoke' }, t().lidAccessLabel);
          } else {
            const ok = await ctx.sheet.open({
              title: t().lidAccessGrantTitle,
              message: t().lidAccessAskBody,
              body: accessScope(),
              accept: t().lidAccessGrantOk,
            });
            if (!ok) return;
            action.disabled = true;
            drawn.delete(lidCard);
            await grantAccess();
          }
          refresh();
        });
        line.appendChild(action);
        return line;
      }

      // The status is read again every half minute. A card is rebuilt only when
      // what it shows has changed or its switch was used, so a refresh does not
      // interrupt someone choosing a time.
      const drawn = new Map();

      function settingCard(card, { title, lines, warning, active, activeText, picker, onStart, onStop, access }) {
        const shows = JSON.stringify([active, activeText, access]);
        if (drawn.get(card) === shows) return;
        drawn.set(card, shows);
        card.textContent = '';
        card.classList.toggle('active', active);
        // The switch shows the state read back from the system, so a cancelled
        // administrator prompt leaves it where it was once the status refreshes.
        const toggle = switchInput(title, active, (on) => {
          toggle.disabled = true;
          drawn.delete(card);
          return on ? onStart() : onStop();
        });
        card.appendChild(settingHead({ title, lines, warning, control: toggle }));

        const controls = el('div', 'setting-controls');
        if (active) {
          controls.appendChild(activeMark(activeText));
        } else {
          picker.sync();
          controls.appendChild(picker.node);
        }
        card.appendChild(controls);
        if (access) card.appendChild(accessLine(access));
      }

      function render() {
        renderTiles();
        const st = state.status || { keepAwake: { active: false }, lidSleepDisabled: false };

        settingCard(keepCard, {
          title: t().keepAwakeTitle,
          lines: t().keepAwakePoints,
          active: st.keepAwake.active,
          activeText: st.keepAwake.active && st.keepAwake.expiresAt ? format(t().keepAwakeActive, { time: clock(st.keepAwake.expiresAt) }) : '',
          picker: keepPicker,
          onStart: async () => {
            await ctx.run('power.keep-awake', { minutes: keepPicker.minutes() }, { label: t().keepAwakeLabel });
            refresh();
          },
          onStop: async () => {
            await ctx.run('power.keep-awake', { off: true }, { label: t().keepAwakeLabel });
            refresh();
          },
        });

        settingCard(lidCard, {
          title: t().lidTitle,
          lines: t().lidPoints,
          warning: t().lidWarning,
          active: st.lidSleepDisabled,
          activeText: st.lidRestoreAt ? format(t().lidActive, { time: clock(st.lidRestoreAt) }) : t().lidActiveNoRestore,
          picker: lidPicker,
          onStart: () => switchLid(() => ({ sleep: 'off', minutes: lidPicker.minutes() })),
          onStop: () => switchLid(() => ({ sleep: 'on' })),
          access: state.status ? st.lidAccess || 'none' : null,
        });
      }

      const keepPicker = timePicker('open', t().keepAwakeTitle);
      const lidPicker = timePicker('closed', t().lidTitle);
      render();
      refresh();
      // The remaining time counts down, so the tiles are re-read while shown.
      const timer = setInterval(refresh, 30000);
      // The end time follows the clock, which a refresh is too slow for.
      const ticker = setInterval(() => {
        keepPicker.sync();
        lidPicker.sync();
      }, 1000);
      this.unmount = () => {
        clearInterval(timer);
        clearInterval(ticker);
      };
    },
  });
})();
