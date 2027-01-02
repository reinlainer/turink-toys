'use strict';

// Several Claude desktop apps side by side, one row each. A row's button, or a
// click anywhere on it, starts that Claude or brings it to the front, and what
// it waits for or what went wrong is said in the row itself.
//
// The app follows the Claudes and signs them in (claudes.js); this screen draws
// the state it sends and passes on what the person chooses. An email password
// is only ever typed here, never shown again.

(function () {
  const order = window.TurinkMenuOrder;
  // Tells a row dragged here apart from anything else that is dragged.
  const ROW_TYPE = 'application/x-turink-claude';
  const screens = (window.TurinkScreens = window.TurinkScreens || []);

  // What helps with each problem, offered beside it. The row itself keeps
  // opening the Claude, so a mailbox in trouble never stands in the way.
  const HELP = {
    MAIL_LOGIN_FAILED: 'edit',
    CERTIFICATE: 'edit',
    SECURITY_MISMATCH: 'edit',
    OTHER_ADDRESS: 'edit',
    MAIL_CONNECT_FAILED: 'retry',
    MAIL_FAILED: 'retry',
    NOT_ALLOWED: 'settings',
    HIDDEN: 'settings',
  };
  // Where the form starts when it is opened to mend one of them.
  const FIELD = { MAIL_LOGIN_FAILED: 'password', OTHER_ADDRESS: 'email' };
  const PORTS = { tls: '993', starttls: '143', none: '143' };

  screens.push({
    id: 'claude',
    icon: 'windows',
    tasks: ['claude.list', 'claude.create', 'claude.open', 'claude.rename', 'claude.reorder', 'claude.quit', 'claude.remove'],

    mount(root, ctx) {
      const { el, icon, s, format } = ctx;
      const t = () => s().claude;
      const api = window.turink;
      let state = { ready: false, claudes: [] };
      let drawn = '';
      let keep = null; // the control to focus once it can be again
      let from = null; // what has the focus until then
      let dragging = null; // the id of the row being dragged

      const head = el('div', 'folders-head');
      head.appendChild(ctx.header(s().nav.claude, t().subtitle));
      const buttons = el('div', 'folders-buttons');
      const all = button('button', t().openAll, () => {
        keep = `main:${state.claudes.find((item) => item.state === 'off').id}`;
        from = all;
        api.openAllClaudes();
      });
      const add = button('button primary', t().add, () => edit(null));
      add.prepend(icon('plus', null, 14));
      buttons.append(all, add);
      head.appendChild(buttons);
      const list = el('section', 'card claude-list');
      root.append(head, list);

      function button(className, label, onClick) {
        const node = el('button', className);
        node.appendChild(el('span', null, label));
        node.addEventListener('click', onClick);
        return node;
      }

      function show(next) {
        state = next;
        // Drawing would take the row out from under the pointer, so it waits for
        // the drag to end.
        if (dragging) return;
        // Drawn again only for a change, and with the focus put back, so the
        // keyboard stays where it was.
        const now = JSON.stringify(state);
        if (now === drawn) return;
        drawn = now;
        const { activeElement } = document;
        if (list.contains(activeElement)) keep = activeElement.dataset.key;
        else if (activeElement !== document.body && activeElement !== from) keep = null;
        render();
        if (keep) focus(keep);
      }

      // A button that is hidden while its Claude starts cannot take the focus,
      // so it is remembered for when the button is back.
      function focus(key) {
        const node = [...list.querySelectorAll('[data-key]')].find((item) => item.dataset.key === key);
        node?.focus();
        keep = node && node === document.activeElement ? null : key;
        from = document.activeElement;
      }

      // ------------------------------------------------ rows

      // The one thing a row's button does now, or null while there is nothing to
      // do but wait.
      function mainAction(item) {
        if (item.state === 'starting' || item.state === 'signing') return null;
        const label = item.problem === 'OPEN_FAILED' ? t().retry : item.state === 'off' ? t().start : t().open;
        return { label, run: () => api.openClaude(item.id) };
      }

      // The line that says how the Claude is, and the links that help with it.
      function note(item) {
        if (item.problem) return trouble(item, item.problem, () => api.retryClaude(item.id));
        if (item.lookup) return lookup(item);
        if (item.state === 'waiting') {
          return item.email ? { kind: 'waiting', text: t().askInClaude } : { kind: 'waiting', text: t().noEmail, help: [[t().addEmail, () => edit(item, 'email')]] };
        }
        if (item.elsewhere) return { kind: 'running', text: t().elsewhere };
        // A Claude can ask for a sign-in again while it runs, so its mail can
        // always be looked for.
        const help = item.state === 'running' ? [[t().checkMail, () => (item.email ? api.checkClaudeMail(item.id) : edit(item, 'email'))]] : [];
        return { kind: item.state, text: t().states[item.state], help };
      }

      function trouble(item, code, retry) {
        const help = {
          edit: [t().editShort, () => edit(item, FIELD[code] || 'server', code)],
          retry: [t().retry, retry],
          settings: [t().openSettings, () => api.openSettings('automation')],
        }[HELP[code]];
        return { kind: 'problem', text: t().problems[code], help: help ? [help] : [] };
      }

      // How the look for a sign-in mail goes, and what can be done with the mail.
      function lookup(item) {
        const { step, received, code, problem } = item.lookup;
        const again = () => api.checkClaudeMail(item.id);
        const inBrowser = [t().mailInBrowser, () => api.useClaudeMail(item.id, 'browser')];
        const time = new Date(received).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
        switch (step) {
          case 'looking':
            return { kind: 'busy', text: t().mailLooking, help: [[s().cancel, () => api.stopClaudeMail(item.id)]] };
          case 'link':
            return { kind: 'mail', text: format(t().mailLink, { time }), help: [[t().mailSignIn, () => api.useClaudeMail(item.id, 'claude')], inBrowser] };
          case 'code':
            return { kind: 'mail', text: format(t().mailCode, { code, time }), help: [[t().mailCopy, () => copy(code)]] };
          case 'sending':
            return { kind: 'busy', text: t().mailSending };
          case 'sent':
            return { kind: 'running', text: t().mailSent, help: [inBrowser] };
          case 'none':
            return { kind: 'off', text: t().mailNone, help: [[t().mailAgain, again]] };
          default: {
            const said = trouble(item, problem, again);
            // Back from the settings, the mail is there to be used again.
            if (HELP[problem] === 'settings') said.help[0][1] = () => api.openSettings('automation').then(again);
            return said;
          }
        }
      }

      async function copy(code) {
        await navigator.clipboard.writeText(code);
        ctx.toast(t().mailCopied, 'done');
      }

      // What tells one row from the next at a glance: the number a name ends
      // with, or else its first letter.
      function initial(name) {
        return /\d{1,2}$/.exec(name.trim())?.[0] || [...name.trim()][0].toUpperCase();
      }

      function row(item) {
        const node = el('div', 'claude-row');
        const text = el('div', 'claude-text');
        const name = el('div', 'claude-name', item.name);
        name.title = item.elsewhere ? item.id : item.name;
        text.appendChild(name);
        if (item.email) {
          const email = el('div', 'claude-email', item.email);
          email.title = item.email;
          text.appendChild(email);
        }
        const { kind, text: said, help = [] } = note(item);
        const line = el('div', `claude-note ${kind}`);
        const words = el('span', 'claude-said', said);
        words.title = said;
        line.append(el('span', ['starting', 'signing', 'busy'].includes(kind) ? 'spinner' : 'status-dot'), words);
        help.forEach(([label, run], i) => {
          const link = button('text-button', label, run);
          link.dataset.key = `help${i}:${item.id}`;
          line.appendChild(link);
        });
        text.appendChild(line);

        const action = mainAction(item);
        const main = button('button claude-main', action ? action.label : '', () => action.run());
        main.dataset.key = `main:${item.id}`;
        main.classList.toggle('empty', !action);
        if (action) main.setAttribute('aria-label', `${item.name}, ${action.label}`);
        const label = format(t().more, { name: item.name });
        const more = button('icon-button', '', () => menu(item, more));
        more.replaceChildren(icon('other'));
        more.title = label;
        more.setAttribute('aria-label', label);
        more.setAttribute('aria-haspopup', 'menu');
        more.dataset.key = `more:${item.id}`;
        more.classList.toggle('empty', Boolean(item.elsewhere));

        const mark = el('span', 'folder-icon claude-mark', initial(item.name));
        mark.setAttribute('aria-hidden', 'true');
        node.append(mark, text, main, more);
        if (action) {
          node.classList.add('ready');
          node.addEventListener('click', (event) => {
            if (!event.target.closest('button')) action.run();
          });
        }
        return node;
      }

      // The ones a person added can be put in another order by dragging a row, or
      // with ⌥↑ and ⌥↓ from anywhere in it. The default one stays on top.
      const added = () => state.claudes.filter((item) => !item.isDefault && !item.elsewhere);

      async function move(id, to) {
        const outcome = await ctx.run('claude.reorder', { id, position: to + 1 }, { quiet: true });
        if (outcome.ok) api.refreshClaudes();
      }

      function clearMarks() {
        for (const node of list.querySelectorAll('.drop-before, .drop-after')) node.classList.remove('drop-before', 'drop-after');
      }

      function makeSortable(node, id) {
        const indexOf = (key) => added().findIndex((item) => item.id === key);
        const grip = el('span', 'folder-grip');
        grip.appendChild(icon('grip', null, 16));
        grip.title = t().reorder;
        node.prepend(grip);
        node.draggable = true;
        node.addEventListener('keydown', (event) => {
          if (!event.altKey || (event.key !== 'ArrowUp' && event.key !== 'ArrowDown')) return;
          event.preventDefault();
          const to = indexOf(id) + (event.key === 'ArrowUp' ? -1 : 1);
          if (to >= 0 && to < added().length) move(id, to);
        });
        node.addEventListener('dragstart', (event) => {
          dragging = id;
          event.dataTransfer.setData(ROW_TYPE, id);
          event.dataTransfer.effectAllowed = 'move';
          node.classList.add('dragging');
        });
        node.addEventListener('dragend', () => {
          dragging = null;
          node.classList.remove('dragging');
          clearMarks();
          show(state);
        });
        node.addEventListener('dragover', (event) => {
          if (!dragging || dragging === id) return;
          event.preventDefault();
          event.dataTransfer.dropEffect = 'move';
          // Measured against the row itself: the event often fires on something
          // inside it, whose own offset would put the line wrong.
          const box = node.getBoundingClientRect();
          const after = event.clientY > box.top + box.height / 2;
          node.classList.toggle('drop-after', after);
          node.classList.toggle('drop-before', !after);
        });
        node.addEventListener('dragleave', (event) => {
          if (!node.contains(event.relatedTarget)) node.classList.remove('drop-before', 'drop-after');
        });
        node.addEventListener('drop', (event) => {
          if (!dragging || dragging === id) return;
          event.preventDefault();
          const at = indexOf(dragging);
          const to = order.dropIndex(at, indexOf(id), node.classList.contains('drop-after'));
          if (at !== -1 && to !== at) move(dragging, to);
        });
      }

      function render() {
        const { ready, installed, damaged, claudes } = state;
        list.textContent = '';
        all.hidden = claudes.filter((item) => item.state === 'off').length < 2 || !installed;
        add.disabled = !installed;
        if (!ready) return;
        if (!installed) {
          list.appendChild(el('p', 'claude-empty', t().notInstalled));
          return;
        }
        if (damaged) list.appendChild(el('p', 'notice warn', t().damaged));
        const sortable = added().length > 1;
        list.classList.toggle('sortable', sortable);
        for (const item of claudes) {
          const node = row(item);
          if (sortable && !item.isDefault && !item.elsewhere) makeSortable(node, item.id);
          list.appendChild(node);
        }
      }

      async function menu(item, at) {
        const box = at.getBoundingClientRect();
        const running = item.state !== 'off';
        const chosen = await api.fileMenu(
          [
            { id: 'edit', label: t().edit },
            ...(running ? [{ type: 'separator' }, { id: 'quit', label: t().quit }] : item.isDefault ? [] : [{ type: 'separator' }, { id: 'remove', label: t().remove }]),
          ],
          { x: box.left, y: box.bottom + 4 }
        );
        if (chosen) await { edit: () => edit(item), quit: () => quit(item), remove: () => remove(item) }[chosen]();
      }

      async function quit(item) {
        const outcome = await ctx.run('claude.quit', { id: item.id }, {
          quiet: true,
          confirm: () => ctx.sheet.open({ title: format(t().quitTitle, item), message: t().quitBody, accept: t().quitOk, tone: 'danger' }),
        });
        if (outcome.ok && !outcome.result.quit) ctx.toast(format(t().stillOpen, item), 'error');
        focus(`more:${item.id}`);
      }

      async function remove(item) {
        const at = state.claudes.findIndex((other) => other.id === item.id);
        const next = state.claudes[at + 1] || state.claudes[at - 1];
        const outcome = await ctx.run('claude.remove', { id: item.id }, {
          quiet: true,
          confirm: () => ctx.sheet.open({ title: format(t().removeTitle, item), message: t().removeBody, accept: s().moveToTrash, tone: 'danger' }),
        });
        if (!outcome.ok) return focus(`more:${item.id}`);
        ctx.toast(format(t().removed, item), 'done');
        focus(`main:${next.id}`);
        api.refreshClaudes();
      }

      // ------------------------------------------------ adding and editing

      function freeName() {
        const taken = new Set(state.claudes.map((item) => item.name.toLowerCase()));
        let n = 2;
        while (taken.has(`claude ${n}`)) n += 1;
        return `Claude ${n}`;
      }

      async function edit(item, start = 'name', problem = item?.problem) {
        const form = createForm(item, problem);
        const closed = ctx.sheet.open({ title: item ? t().editTitle : t().addTitle, body: form.node, accept: item ? s().mcp.mailSave : t().addOk, submit: form.submit });
        form.begin(start);
        if (!(await closed)) form.cancel();
        if (item) focus(`more:${item.id}`);
        else if (form.added()) focus(`main:${form.added()}`);
        else add.focus();
      }

      // The name, and below it the address with only what the app cannot find out
      // by itself: a known service or an address on a domain already in use needs
      // no server, and any other only the server's name.
      function createForm(item, problem) {
        const node = el('div', 'claude-form');
        const inputs = {};
        let settled = null; // the address the fields below were last filled in for
        let probed = null; // the server the security and port belong to
        let probing = null;
        let detail = null; // summary: found without asking, server: only its name is asked for, exact: everything can be changed
        let skipping = false;
        let busy = false;
        let cancelled = false;
        let added = null;

        function field(key, label, { type = 'text', value = '', placeholder = '' } = {}) {
          const box = el('label', 'inline-field');
          box.dataset.field = key;
          const input = el(type === 'select' ? 'select' : 'input');
          if (type !== 'select') Object.assign(input, { type, value, placeholder, spellcheck: false, autocomplete: 'off' });
          input.addEventListener('input', () => busy || complain(null));
          box.append(el('span', null, label), input);
          inputs[key] = input;
          return box;
        }

        const name = field('name', t().name, { value: item ? item.name : freeName() });
        inputs.name.maxLength = 60;
        const email = field('email', t().email, { value: item?.email || '', placeholder: 'name@example.com' });
        const password = field('password', t().password, { type: 'password' });
        const server = field('server', t().server, { placeholder: 'mail.example.com' });
        const security = field('security', t().security, { type: 'select' });
        for (const [value, label] of [['tls', 'TLS'], ['starttls', 'STARTTLS'], ['none', t().securityNone]]) {
          const option = el('option', null, label);
          option.value = value;
          inputs.security.appendChild(option);
        }
        const port = field('port', t().port, { value: PORTS.tls });
        const exact = el('div', 'field-row');
        exact.append(security, port);
        const found = el('span');
        const connection = el('p', 'claude-connection');
        connection.append(
          found,
          button('text-button', t().connectionChange, () => {
            if (busy) return;
            complain(null);
            arrange('exact');
            inputs.server.focus();
          })
        );
        const hint = el('p', 'muted', t().emailHint);
        const appPassword = el('p', 'muted', t().appPassword);
        const status = el('div', 'claude-status');
        status.setAttribute('aria-live', 'polite');
        node.append(name, email, hint, password, appPassword, server, exact, connection, status);

        function arrange(next) {
          detail = next;
          server.hidden = !['server', 'exact'].includes(detail);
          exact.hidden = detail !== 'exact';
          // Leaves room for every field at the smallest window.
          hint.hidden = detail === 'exact';
          connection.hidden = !['summary', 'server'].includes(detail);
          const values = { server: inputs.server.value, security: inputs.security.selectedOptions[0]?.label, port: inputs.port.value };
          found.textContent = detail === 'summary' ? `${values.server} · ${format(t().connection, values)}` : probed ? format(t().connection, values) : t().connectionPending;
        }

        function connect({ server: host, security: mode, port: number }) {
          inputs.server.value = host;
          inputs.security.value = mode;
          inputs.port.value = String(number);
          probed = host;
        }

        async function fill() {
          const typed = inputs.email.value.trim();
          if (typed === settled) return;
          settled = typed;
          const suggestion = typed ? await api.suggestMailServer(typed) : null;
          if (settled !== typed) return;
          const stored = suggestion?.stored && problem !== 'MAIL_LOGIN_FAILED';
          inputs.password.placeholder = stored ? t().passwordStored : '';
          appPassword.hidden = !suggestion?.server || suggestion.stored || suggestion.security === 'none';
          if (suggestion?.server) {
            connect(suggestion);
            arrange('summary');
          } else {
            if (detail === 'summary') {
              inputs.server.value = '';
              probed = null;
            }
            arrange(suggestion ? 'server' : null);
          }
        }

        // Asks the server how it takes connections, without the account.
        async function probe() {
          const host = inputs.server.value.trim();
          if (!host || host === probed || detail !== 'server') return true;
          say(t().probing);
          if (probing?.host !== host) probing = { host, answer: api.probeMailServer(host) };
          const answer = await probing.answer;
          if (probing?.host !== host || detail !== 'server') return false;
          if (!answer.ok) {
            probing = null;
            complain({ field: 'server', code: answer.code });
            return false;
          }
          say(busy ? t().checking : '');
          connect({ ...answer, server: host });
          arrange(detail);
          return true;
        }

        function say(text) {
          status.replaceChildren(...(text ? [el('span', 'spinner'), el('span', 'muted', text)] : []));
        }

        function complain(problem) {
          for (const input of Object.values(inputs)) input.removeAttribute('aria-invalid');
          say('');
          if (!problem) return;
          const messages = {
            CLAUDE_NAME_INVALID: t().nameInvalid,
            CLAUDE_NAME_TAKEN: t().nameTaken,
            BAD_USER: t().badEmail,
            BAD_PASSWORD: t().badPassword,
            BAD_SERVER: t().badServer,
            BAD_PORT: s().mcp.mailBadPort,
            TOO_MANY: t().tooMany,
          };
          const atServer = problem.field === 'server' && problem.code === 'MAIL_CONNECT_FAILED';
          status.appendChild(el('span', 'warning', atServer ? t().checkServer : messages[problem.code] || t().problems[problem.code] || t().notSaved));
          if (problem.code === 'MAIL_CONNECT_FAILED' && !atServer) {
            status.appendChild(
              button('text-button', t().saveAnyway, () => {
                skipping = true;
                document.getElementById('confirm-accept').click();
              })
            );
          }
          const key = problem.code === 'MAIL_LOGIN_FAILED' ? 'password' : problem.field;
          if (!inputs[key]) return;
          if (key === 'port' || key === 'security') arrange('exact');
          inputs[key].setAttribute('aria-invalid', 'true');
          inputs[key].focus();
        }

        // The fields keep still while they are checked, so what is saved is what
        // is shown.
        function setBusy(on) {
          busy = on;
          for (const input of Object.values(inputs)) input.readOnly = on;
        }

        async function submit() {
          const skipCheck = skipping;
          skipping = false;
          complain(null);
          setBusy(true);
          try {
            await fill();
            if (detail && !(await probe())) return false;
            const values = Object.fromEntries(Object.entries(inputs).map(([key, input]) => [key, input.value]));
            if (detail) say(t().checking);
            if (cancelled) return false;
            const outcome = await api.saveClaude({ ...values, id: item?.id || null, skipCheck });
            if (outcome.ok) added = outcome.id;
            else complain(outcome);
            return outcome.ok;
          } finally {
            setBusy(false);
          }
        }

        inputs.email.addEventListener('input', () => {
          inputs.password.disabled = !inputs.email.value.trim();
        });
        inputs.email.addEventListener('blur', fill);
        inputs.server.addEventListener('blur', () => busy || probe());
        inputs.server.addEventListener('input', () => {
          if (detail !== 'server') return;
          probed = null;
          arrange('server');
        });
        inputs.security.addEventListener('change', () => {
          if (Object.values(PORTS).includes(inputs.port.value)) inputs.port.value = PORTS[inputs.security.value];
        });
        inputs.password.disabled = !inputs.email.value;
        appPassword.hidden = true;
        arrange(null);

        return {
          node,
          submit,
          added: () => added,
          cancel() {
            cancelled = true;
            api.cancelClaudeSave();
          },
          // Opened from a row in trouble, the form says the same and starts where
          // it can be mended.
          async begin(key) {
            inputs[key === 'server' ? 'name' : key].focus();
            inputs[key === 'server' ? 'name' : key].select();
            await fill();
            if (key === 'server') arrange('exact');
            if (HELP[problem] === 'edit') complain({ field: FIELD[problem] || 'server', code: problem });
          },
        };
      }

      this.onClaudesChanged = show;
      api.claudes().then(show);
    },
  });
})();
