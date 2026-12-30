'use strict';

// Small tools that do not justify a screen of their own sit here as cards, and
// move out to their own screen once they grow. Below them, tasks no screen has
// claimed get the form generated from their manifest, which is what keeps a
// newly added task reachable from the window before anyone designs for it.

(function () {
  const { statusLine, points, switchInput, settingHead, activeMark } = window.TurinkDom;
  const screens = (window.TurinkScreens = window.TurinkScreens || []);

  // While the helper is starting or waiting for permission the state changes
  // without the window doing anything, so it is read again until it settles.
  const PENDING = ['starting', 'needs-permission', 'shortcut-off', 'stopped'];

  screens.push({
    id: 'other',
    icon: 'other',
    // The cards' own tasks. app.js appends the unclaimed ones as `generated`.
    tasks: ['mouse.status', 'mouse.reverse', 'mouse.capture', 'tunnel.status', 'tunnel.enable', 'tunnel.target', 'tunnel.install', 'tunnel.uninstall'],

    mount(root, ctx) {
      const { s } = ctx;
      root.appendChild(ctx.header(s().nav.other, s().other.subtitle));

      const cards = [];
      if (ctx.taskById('mouse.status')) cards.push(mountMouseCard(root, ctx));
      if (ctx.taskById('tunnel.status')) cards.push(mountTunnelCard(root, ctx));
      mountGenerated(root, ctx, (this.generated || []).map(ctx.taskById).filter(Boolean));
      this.unmount = () => cards.forEach((card) => card.stop());
    },
  });

  // Keeps a card in step with a state that changes without the window doing
  // anything: reads it, and again every two seconds for as long as `again` says.
  // The card is drawn when the state changed, or when `refresh` is called after
  // an action. Drawing it over on every read would take the keyboard focus off
  // whatever in it had it. `draw` returns false to be asked again next time.
  function follow(ctx, task, { draw, again }) {
    let timer = null;
    let stopped = false;
    let status = null;
    let drawn = null;

    async function read(force) {
      const outcome = await ctx.peek(task);
      // The screen may have closed, or another read finished, in the meantime.
      if (stopped) return;
      if (outcome.ok) status = outcome.result;
      const now = JSON.stringify(status);
      if ((force || now !== drawn) && draw(status) !== false) drawn = now;
      clearTimeout(timer);
      if (again(status)) timer = setTimeout(read, 2000);
    }

    return {
      refresh: () => read(true),
      stop() {
        stopped = true;
        clearTimeout(timer);
      },
    };
  }

  // The mouse tools share one helper and its permission, so they share a card: a switch for each, and the helper's state once below them.
  const MOUSE_TOOLS = [
    { task: 'mouse.reverse', words: 'wheel', read: (status) => ({ on: status.reversing, helper: status.helper }) },
    { task: 'mouse.capture', words: 'capture', read: (status) => status.capture },
  ];

  function mountMouseCard(root, ctx) {
    const { el, s } = ctx;
    const t = () => s().other;
    const card = el('section', 'card setting-card');
    root.appendChild(card);
    let status = null;

    const read = (tool) => (status ? tool.read(status) : { on: false, helper: 'off' });

    const { refresh, stop } = follow(ctx, 'mouse.status', {
      draw(next) {
        status = next;
        render();
      },
      again: () => MOUSE_TOOLS.some((tool) => PENDING.includes(read(tool).helper)),
    });

    function toolRow(tool) {
      const title = t()[`${tool.words}Title`];
      const { on, helper } = read(tool);
      // The switch shows the state read back from the core, not the click, so
      // a failed run leaves it where it was. Both wait while one is changing,
      // since the change restarts the helper they share.
      const toggle = switchInput(title, on, async (wanted) => {
        for (const other of card.querySelectorAll('input.switch')) other.disabled = true;
        await ctx.run(tool.task, wanted ? {} : { off: true }, { label: title });
        refresh();
      });
      toggle.disabled = !status;
      return settingHead({
        title,
        lines: t()[`${tool.words}Points`],
        warning: helper === 'shortcut-off' ? t().captureShortcutOff : null,
        control: toggle,
      });
    }

    // Null when there is nothing to say of the helper: every tool is off, or the
    // only one on is held up by its shortcut, which its own row explains.
    function helperLine() {
      const helpers = MOUSE_TOOLS.map(read).filter((tool) => tool.on).map((tool) => tool.helper);
      if (helpers.length === 0) return null;
      const controls = el('div', 'setting-controls');
      const warn = (words, steps) => {
        const box = el('div', 'setting-text full');
        box.appendChild(el('p', 'warning', words));
        if (steps) box.appendChild(points(steps));
        controls.appendChild(box);
      };
      if (helpers.includes('needs-permission')) {
        warn(t().mouseNeedsPermission, t().mousePermissionPoints);
        const open = el('button', 'button', t().mouseOpenSettings);
        open.addEventListener('click', () => window.turink.openSettings('accessibility'));
        const reveal = el('button', 'button', t().mouseRevealHelper);
        reveal.addEventListener('click', () => window.turink.revealMouseHelper());
        controls.append(open, reveal);
      } else if (helpers.includes('stopped')) {
        warn(t().mouseStopped);
      } else if (helpers.includes('starting')) {
        controls.appendChild(el('span', 'muted', t().mouseStarting));
      } else if (!helpers.includes('active')) {
        return null;
      } else {
        controls.appendChild(activeMark(t().mouseActive));
      }
      return controls;
    }

    function render() {
      card.textContent = '';
      card.classList.toggle('active', MOUSE_TOOLS.some((tool) => read(tool).helper === 'active'));
      MOUSE_TOOLS.forEach((tool, index) => {
        if (index > 0) card.appendChild(el('div', 'card-divider'));
        card.appendChild(toolRow(tool));
      });
      const line = helperLine();
      if (line) card.append(el('div', 'card-divider'), line);
    }

    render();
    refresh();
    return { stop };
  }

  // The proxy tunnel card. The daemon decides on its own when the tunnel is up,
  // so the card reads the state every two seconds while it is on screen and
  // shows what it reads, never what it assumed after a click.
  const DIRECTBRIDGE = { server: '192.168.49.1', port: 8282 };

  function mountTunnelCard(root, ctx) {
    const { el, s } = ctx;
    const t = () => s().other;
    const card = el('section', 'card setting-card tunnel-card');
    root.appendChild(card);
    let status = null;
    let installing = false; // the switch was turned on before the tunnel was installed
    let removedNote = false;
    let draft = null; // server and port being edited, before Save

    const { refresh, stop } = follow(ctx, 'tunnel.status', {
      draw(next) {
        status = next;
        // Typing in a field must not be undone by a redraw.
        const field = document.activeElement;
        if (card.contains(field) && field.type === 'text') return false;
        render();
        return true;
      },
      again: () => true,
    });

    // The wording of the time lives in the strings, so a locale can spell it
    // out (오후 2시 42분) or keep the clock form (2:42 PM).
    function since(iso) {
      const d = new Date(iso);
      const hour = d.getHours() % 12 || 12;
      return t().tunnelOnSince
        .replace('{period}', d.getHours() < 12 ? t().tunnelAm : t().tunnelPm)
        .replace('{hour}', hour)
        .replace('{minute}', d.getMinutes())
        .replace('{mm}', String(d.getMinutes()).padStart(2, '0'));
    }

    function targetRow() {
      const current = draft || { server: status.server, port: String(status.port) };
      const row = el('div', 'field-row');
      const field = (label, value, width, key) => {
        const box = el('label', 'inline-field');
        box.appendChild(el('span', null, label));
        const input = el('input');
        input.type = 'text';
        input.value = value;
        input.spellcheck = false;
        input.style.width = width;
        input.addEventListener('input', () => {
          draft = { ...current, ...(draft || {}), [key]: input.value.trim() };
          renderActions();
        });
        box.appendChild(input);
        return box;
      };
      row.appendChild(field(t().tunnelServer, current.server, '150px', 'server'));
      row.appendChild(field(t().tunnelPort, current.port, '80px', 'port'));
      const actions = el('div', 'field-actions');
      row.appendChild(actions);

      function renderActions() {
        actions.textContent = '';
        const shown = draft || { server: status.server, port: String(status.port) };
        const isDefault = shown.server === DIRECTBRIDGE.server && Number(shown.port) === DIRECTBRIDGE.port;
        const changed = draft && (draft.server !== status.server || Number(draft.port) !== status.port);
        if (isDefault && !changed) {
          actions.appendChild(el('span', 'muted', t().tunnelDefaultNote));
          return;
        }
        if (!isDefault) {
          const reset = el('button', 'text-button', t().tunnelReset);
          reset.addEventListener('click', async () => {
            draft = null;
            await ctx.run('tunnel.target', { default: true }, { label: t().tunnelTitle, quiet: true });
            refresh();
          });
          actions.appendChild(reset);
        }
        if (changed) {
          const save = el('button', 'button primary small', t().tunnelSave);
          save.addEventListener('click', async () => {
            const outcome = await ctx.run('tunnel.target', { server: draft.server, port: Number(draft.port) }, { label: t().tunnelTitle, quiet: true });
            if (outcome.ok) draft = null;
            refresh();
          });
          actions.appendChild(save);
        }
      }
      renderActions();
      return row;
    }

    function render() {
      card.textContent = '';
      const installed = Boolean(status && status.installed);
      const on = installed && status.enabled;
      card.classList.toggle('active', Boolean(status && status.state === 'on'));

      const toggle = switchInput(t().tunnelTitle, on || installing, async (wanted) => {
        removedNote = false;
        if (!installed) {
          installing = wanted;
          render();
          return;
        }
        toggle.disabled = true;
        await ctx.run('tunnel.enable', wanted ? {} : { off: true }, { label: t().tunnelTitle, quiet: true });
        refresh();
      });
      toggle.disabled = !status;
      card.appendChild(settingHead({ title: t().tunnelTitle, lines: t().tunnelPoints, control: toggle }));

      if (!status) return;

      // Turned on for the first time: one installation under the administrator prompt.
      if (!installed && installing) {
        card.appendChild(el('div', 'card-divider'));
        card.appendChild(el('p', 'notice', t().tunnelInstallBody));
        const row = el('div', 'setting-controls');
        const install = el('button', 'button primary', t().tunnelInstall);
        install.addEventListener('click', async () => {
          install.disabled = true;
          const outcome = await ctx.runElevated('tunnel.install', {}, t().tunnelTitle);
          installing = false;
          if (!outcome.ok) install.disabled = false;
          refresh();
        });
        const cancel = el('button', 'button', t().tunnelCancel);
        cancel.addEventListener('click', () => {
          installing = false;
          render();
        });
        row.append(install, cancel);
        card.appendChild(row);
        return;
      }

      if (!on) {
        if (removedNote) card.appendChild(el('p', 'muted card-foot', t().tunnelRemoved));
        if (installed) {
          const foot = el('div', 'card-foot');
          const remove = el('button', 'text-button subtle', t().tunnelRemove);
          remove.addEventListener('click', async () => {
            const ok = await ctx.sheet.open({
              title: t().tunnelRemoveTitle,
              message: t().tunnelRemoveBody,
              accept: t().tunnelRemoveOk,
              tone: 'danger',
            });
            if (!ok) return;
            const outcome = await ctx.runElevated('tunnel.uninstall', {}, t().tunnelRemove);
            if (outcome.ok) removedNote = true;
            refresh();
          });
          foot.appendChild(remove);
          card.appendChild(foot);
        }
        return;
      }

      card.appendChild(el('div', 'card-divider'));
      card.appendChild(targetRow());

      const target = `${status.server}:${status.port}`;
      if (status.state === 'on') {
        card.appendChild(statusLine('on', t().tunnelOnTitle, status.since ? `· ${since(status.since)}` : null));
        const detail = el('p', 'muted');
        const parts = t().tunnelOnDetail.split('{server}');
        detail.append(parts[0], el('span', 'mono', target), parts[1] || '');
        card.appendChild(detail);
      } else if (status.state === 'problem') {
        card.appendChild(statusLine('warn', t().tunnelProblemTitle));
        const box = el('p', 'notice warn', t().tunnelProblemBody);
        if (status.isDefault) box.append(' ', t().tunnelProblemDirectBridge);
        card.appendChild(box);
      } else if (status.state === 'stopped') {
        card.appendChild(statusLine('warn', t().tunnelProblemTitle));
        card.appendChild(el('p', 'notice warn', t().tunnelStopped));
      } else {
        card.appendChild(statusLine('wait', t().tunnelWaitingTitle, `· ${t().tunnelWaitingBody}`));
        if (status.isDefault) card.appendChild(el('p', 'muted', t().tunnelWaitingDirectBridge));
      }
    }

    render();
    refresh();
    return { stop };
  }

  function mountGenerated(root, ctx, tasks) {
    if (tasks.length === 0) return;
    const { el, s } = ctx;
    let chosen = tasks[0];
    let state = {};

    const tabs = el('div', 'segmented');
    const card = el('section', 'card action-card');
    const results = el('section', 'results');
    root.append(tabs, card, results);

    const formContext = {
      strings: s(),
      lastOptions: [],
      async pickOptions(rule, current, multiple) {
        const { values, options } = await ctx.sheet.pickOptions(rule, current, multiple);
        formContext.lastOptions = options;
        return values;
      },
    };

    function renderTabs() {
      tabs.textContent = '';
      tabs.hidden = tasks.length < 2;
      for (const task of tasks) {
        const tab = el('button', 'segment', task.title);
        tab.setAttribute('aria-pressed', String(task === chosen));
        tab.addEventListener('click', () => {
          chosen = task;
          render();
        });
        tabs.appendChild(tab);
      }
    }

    function render() {
      renderTabs();
      state = window.TurinkForm.initialState(chosen);
      card.textContent = '';
      card.appendChild(el('p', 'action-hint', chosen.whenToUse));
      const form = el('div', 'form');
      const go = el('button', 'button primary large', s().run);
      const refresh = () => {
        go.disabled = !window.TurinkForm.isRunnable(chosen, state);
      };
      form.appendChild(window.TurinkForm.build(chosen, state, refresh, formContext));
      card.appendChild(form);

      const bar = el('div', 'action-bar');
      go.addEventListener('click', async () => {
        const outcome = await ctx.run(chosen.id, state);
        if (outcome.ok) results.insertBefore(ctx.resultCard(outcome.shown, { title: chosen.title }), results.firstChild);
      });
      bar.append(go, ctx.commandButton(() => ctx.command(chosen.id, state)));
      card.appendChild(bar);
      refresh();
    }

    render();
  }
})();
