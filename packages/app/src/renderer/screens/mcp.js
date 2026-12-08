'use strict';

// Tools an agent client reaches through "turink-toys mcp". The server is
// registered once for all of them, so it sits above the tabs; each tab is one
// tool with whatever a person has to set up for it. A new tool adds an entry
// to TOOLS.
//
// The server speaks over standard input and output: the agent client starts
// it when needed, so nothing has to keep running or listen on a port, and
// every client that takes a command can use it.

(function () {
  const screens = (window.TurinkScreens = window.TurinkScreens || []);

  const TOOLS = [
    {
      id: 'mail',
      tab: (s) => s.mcp.mailTab,
      tasks: ['mail.status', 'mail.fetch', 'mail.commit', 'mail.send'],
      mount: mountMail,
    },
  ];

  let chosen = TOOLS[0].id;

  screens.push({
    id: 'mcp',
    icon: 'mcp',
    tasks: TOOLS.flatMap((tool) => tool.tasks),

    mount(root, ctx) {
      const { el, s } = ctx;
      root.appendChild(ctx.header(s().nav.mcp, s().mcp.subtitle));
      mountConnect(root, ctx);

      const tabs = el('div', 'segmented');
      const body = el('div', 'mcp-tool');
      root.append(tabs, body);
      let cleanup = null;

      function show() {
        if (cleanup) cleanup();
        tabs.textContent = '';
        for (const tool of TOOLS) {
          const tab = el('button', 'segment', tool.tab(s()));
          tab.type = 'button';
          tab.setAttribute('aria-pressed', String(tool.id === chosen));
          tab.addEventListener('click', () => {
            chosen = tool.id;
            show();
          });
          tabs.appendChild(tab);
        }
        body.textContent = '';
        const tool = TOOLS.find((t) => t.id === chosen);
        cleanup = tool.mount(body, ctx) || null;
      }

      show();
      this.unmount = () => cleanup && cleanup();
    },
  });

  function copyButton(ctx, text) {
    const { el, s } = ctx;
    const button = el('button', 'button small', s().mcp.copy);
    button.type = 'button';
    button.addEventListener('click', async () => {
      await navigator.clipboard.writeText(text);
      button.textContent = s().mcp.copied;
      setTimeout(() => (button.textContent = s().mcp.copy), 1500);
    });
    return button;
  }

  // The ways agent clients take a server: a command line for the ones with
  // one, and the mcpServers entry of a settings file for the rest.
  const CLIENTS = [
    { id: 'json', label: () => 'Claude Desktop', json: true },
    { id: 'claude', label: () => 'Claude Code', text: (cmd) => `claude mcp add --scope user turink-toys -- ${cmd}` },
    { id: 'codex', label: () => 'Codex', text: (cmd) => `codex mcp add turink-toys -- ${cmd}` },
    { id: 'agy', label: () => 'Antigravity', text: (cmd) => `agy mcp add turink-toys ${cmd}` },
  ];
  let client = CLIENTS[0].id;

  async function mountConnect(root, ctx) {
    const { el, s } = ctx;
    const card = el('section', 'card setting-card');
    root.appendChild(card);
    const server = await window.turink.mcpServer();
    const quote = (part) => (/[\s"]/.test(part) ? `"${part.replace(/"/g, '\\"')}"` : part);
    const command = [server.command, ...server.args].map(quote).join(' ');
    const json = JSON.stringify({ mcpServers: { 'turink-toys': server } }, null, 2);

    function render() {
      card.textContent = '';
      const text = el('div', 'setting-text');
      text.appendChild(el('h2', null, s().mcp.connectTitle));
      text.appendChild(el('p', 'muted', s().mcp.connectBody));
      card.appendChild(text);
      const tabs = el('div', 'segmented small');
      for (const c of CLIENTS) {
        const tab = el('button', 'segment', c.label(s()));
        tab.type = 'button';
        tab.setAttribute('aria-pressed', String(c.id === client));
        tab.addEventListener('click', () => {
          client = c.id;
          render();
        });
        tabs.appendChild(tab);
      }
      card.appendChild(tabs);
      const chosen = CLIENTS.find((c) => c.id === client);
      const value = chosen.json ? json : chosen.text(command);
      if (chosen.json) card.appendChild(el('p', 'muted', s().mcp.connectJson));
      const row = el('div', 'command-row');
      row.append(el('code', 'mono command-text', value), copyButton(ctx, value));
      card.appendChild(row);
    }

    render();
  }

  // ------------------------------------------------------------------ mail

  function mountMail(root, ctx) {
    const { el, s } = ctx;
    const t = () => s().mcp;
    const card = el('section', 'card setting-card');
    root.appendChild(card);
    let account = null;
    let editing = false;
    let saving = false;
    let problem = null; // { field, message, offerSkip }
    let stopped = false;
    const draft = { server: '', port: '143', user: '', password: '', smtpServer: '', smtpPort: '25', from: '' };

    async function refresh() {
      const info = await window.turink.mailAccount();
      if (stopped) return;
      account = info.account;
      render();
    }

    function startEditing() {
      editing = true;
      problem = null;
      const stored = account && !account.damaged ? account : null;
      Object.assign(draft, {
        server: stored ? stored.server : '',
        port: stored ? String(stored.port) : '143',
        user: stored ? stored.user : '',
        password: '',
        smtpServer: stored && stored.smtp ? stored.smtp.server : '',
        smtpPort: stored && stored.smtp ? String(stored.smtp.port) : '25',
        from: stored && stored.smtp ? stored.smtp.from : '',
      });
      render();
      card.querySelector('input')?.focus();
    }

    async function save(skipCheck) {
      saving = true;
      problem = null;
      render();
      const result = await window.turink.saveMailAccount({ ...draft, skipCheck });
      saving = false;
      if (result.ok) {
        editing = false;
        draft.password = '';
        await refresh();
        return;
      }
      const messages = {
        BAD_SERVER: t().mailBadServer,
        BAD_PORT: t().mailBadPort,
        BAD_USER: t().mailBadUser,
        BAD_PASSWORD: t().mailBadPassword,
        BAD_FROM: t().mailBadFrom,
        NOT_SAVED: t().mailNotSaved,
        MAIL_CONNECT_FAILED: result.part === 'smtp' ? t().mailSmtpConnectFailed : t().mailConnectFailed,
        MAIL_LOGIN_FAILED: result.part === 'smtp' ? t().mailSmtpLoginFailed : t().mailLoginFailed,
      };
      problem = {
        field: result.field || null,
        message: messages[result.code] || result.message,
        offerSkip: result.code === 'MAIL_CONNECT_FAILED',
      };
      render();
    }

    function field(label, key, type, width, placeholder) {
      const box = el('label', 'inline-field');
      box.appendChild(el('span', null, label));
      const input = el('input');
      input.type = type;
      input.value = draft[key];
      input.spellcheck = false;
      input.autocomplete = 'off';
      input.style.width = width;
      if (placeholder) input.placeholder = placeholder;
      input.disabled = saving;
      if (problem && problem.field === key) input.setAttribute('aria-invalid', 'true');
      input.addEventListener('input', () => {
        draft[key] = input.value;
      });
      input.addEventListener('keydown', (event) => {
        if (event.key === 'Enter') save(false);
      });
      box.appendChild(input);
      return box;
    }

    function form() {
      const wrap = el('div', 'mail-form');
      wrap.appendChild(el('p', 'notice warn', t().mailPlainWarning));
      const row = el('div', 'field-row');
      row.append(
        field(t().mailServer, 'server', 'text', '190px'),
        field(t().mailPort, 'port', 'text', '64px'),
        field(t().mailUser, 'user', 'text', '170px'),
        field(t().mailPassword, 'password', 'password', '150px')
      );
      const sending = el('div', 'field-row');
      sending.append(
        field(t().mailSmtpServer, 'smtpServer', 'text', '190px', t().mailSmtpOptional),
        field(t().mailPort, 'smtpPort', 'text', '64px'),
        field(t().mailFrom, 'from', 'text', '334px')
      );
      wrap.append(row, sending);

      const actions = el('div', 'setting-controls');
      if (saving) {
        actions.appendChild(el('span', 'muted', t().mailChecking));
      } else {
        const ok = el('button', 'button primary', t().mailSave);
        ok.type = 'button';
        ok.addEventListener('click', () => save(false));
        actions.appendChild(ok);
        if (problem && problem.offerSkip) {
          const anyway = el('button', 'button', t().mailSaveAnyway);
          anyway.type = 'button';
          anyway.addEventListener('click', () => save(true));
          actions.appendChild(anyway);
        }
        if (account) {
          const cancel = el('button', 'text-button', t().mailCancel);
          cancel.type = 'button';
          cancel.addEventListener('click', () => {
            editing = false;
            problem = null;
            render();
          });
          actions.appendChild(cancel);
        }
      }
      wrap.appendChild(actions);
      if (problem) wrap.appendChild(el('p', 'warning', problem.message));
      return wrap;
    }

    function accountBox(title, protocol, rows) {
      const box = el('div', rows ? 'account-box' : 'account-box off');
      const head = el('div', 'account-box-head');
      head.append(el('span', null, title), el('span', 'account-tag', protocol));
      box.appendChild(head);
      if (!rows) {
        box.appendChild(el('p', 'muted', t().mailNotSet));
        return box;
      }
      const list = el('dl', 'account-rows');
      for (const [label, value, mono] of rows) list.append(el('dt', null, label), el('dd', mono ? 'mono' : null, value));
      box.appendChild(list);
      return box;
    }

    function render() {
      card.textContent = '';
      const configured = Boolean(account && !account.damaged);
      card.classList.toggle('active', configured && !editing);

      const text = el('div', 'setting-text');
      text.appendChild(el('h2', null, t().mailTitle));
      card.appendChild(text);

      if (!configured || editing) {
        card.appendChild(form());
        return;
      }

      const line = el('div', 'status-line on');
      line.append(el('span', 'status-dot'), el('strong', null, t().mailStored));
      card.appendChild(line);

      // Receiving and sending side by side, each with what it uses.
      const grid = el('div', 'account-grid');
      grid.append(
        accountBox(t().mailReceive, 'IMAP', [
          [t().mailUser, account.user],
          [t().mailServerLabel, `${account.server}:${account.port}`, true],
        ]),
        accountBox(
          t().mailSend,
          'SMTP',
          account.smtp
            ? [
                [t().mailFrom, account.smtp.from],
                [t().mailServerLabel, `${account.smtp.server}:${account.smtp.port}`, true],
              ]
            : null
        )
      );
      card.appendChild(grid);

      const foot = el('div', 'setting-controls');
      const change = el('button', 'button', t().mailChange);
      change.type = 'button';
      change.addEventListener('click', startEditing);
      const remove = el('button', 'text-button subtle', t().mailRemove);
      remove.type = 'button';
      remove.addEventListener('click', async () => {
        const ok = await ctx.sheet.open({
          title: t().mailRemoveTitle,
          message: t().mailRemoveBody,
          accept: t().mailRemoveOk,
          tone: 'danger',
        });
        if (!ok) return;
        await window.turink.removeMailAccount();
        refresh();
      });
      foot.append(change, remove);
      card.appendChild(foot);
    }

    render();
    refresh();
    return () => {
      stopped = true;
      draft.password = '';
    };
  }
})();
