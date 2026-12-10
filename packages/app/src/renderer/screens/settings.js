'use strict';

// The app's own preferences: opening at login, the language, and how the
// sidebar and the menu bar menu are arranged. It sits at the foot of the
// sidebar rather than among the screens, so it is never part of the order it
// edits. The rules for both lists live in menu-order.js, which the main
// process uses to build the menu bar menu from the same saved lists.

(function () {
  const screens = (window.TurinkScreens = window.TurinkScreens || []);
  const order = window.TurinkMenuOrder;

  // Rows dragged here are told apart from anything else by this type; the
  // list they belong to travels with them so one list never takes another's.
  const ROW_TYPE = 'application/x-turink-order';

  screens.push({
    id: 'settings',
    icon: 'gear',
    fixed: true,
    tasks: [],

    mount(root, ctx) {
      const { el, s } = ctx;
      const t = () => s().settings;
      root.appendChild(ctx.header(s().nav.settings, t().subtitle));

      const general = el('section', 'card settings-card');
      const sidebar = el('section', 'card settings-card');
      const tray = el('section', 'card settings-card');
      root.append(general, sidebar, tray);

      let tunnelInstalled = ctx.menu.layout().tunnelInstalled;

      // ------------------------------------------------ general

      function renderGeneral() {
        general.textContent = '';
        general.appendChild(el('h2', null, t().general));

        const login = ctx.loginItem();
        if (login.available) {
          const row = el('div', 'settings-row');
          const label = el('label', 'settings-label', s().loginItem.label);
          label.htmlFor = 'settings-login';
          const toggle = el('input', 'switch');
          toggle.type = 'checkbox';
          toggle.id = 'settings-login';
          toggle.setAttribute('role', 'switch');
          toggle.checked = login.enabled;
          toggle.addEventListener('change', () => ctx.setLoginItem(toggle.checked));
          row.append(label, toggle);
          general.appendChild(row);
        }

        const { available, active, meta } = ctx.locales();
        const row = el('div', 'settings-row');
        const label = el('label', 'settings-label', s().language);
        label.htmlFor = 'settings-language';
        const select = el('select', 'settings-select');
        select.id = 'settings-language';
        for (const code of available) {
          const shown = meta[code] || { flag: '', name: code };
          const option = el('option', null, `${shown.flag}  ${shown.name}`.trim());
          option.value = code;
          select.appendChild(option);
        }
        select.value = active;
        select.addEventListener('change', () => ctx.setLocale(select.value));
        row.append(label, select);
        general.appendChild(row);
      }

      // ------------------------------------------------ shared list

      // A list whose rows are reordered by dragging or with ⌥↑ and ⌥↓. `move`
      // saves the new order and resolves once the card has been drawn again,
      // so focus can follow the row that moved.
      function orderList({ name, label, hintId, items, row, move }) {
        const list = el('ul', 'order-list');
        list.setAttribute('aria-label', label);
        let dragging = null;

        const clearMarks = () => {
          for (const node of list.querySelectorAll('.drop-before, .drop-after')) node.classList.remove('drop-before', 'drop-after');
        };
        const refocus = (id) => {
          const moved = document.querySelector(`.order-list[data-name="${name}"] .order-row[data-id="${CSS.escape(id)}"]`);
          if (moved) moved.focus();
        };
        list.dataset.name = name;

        items.forEach((item, index) => {
          const node = el('li', 'order-row');
          node.tabIndex = 0;
          node.draggable = true;
          node.dataset.id = item.id;
          node.setAttribute('aria-label', item.spoken || item.label);
          node.setAttribute('aria-describedby', hintId);
          node.appendChild(ctx.icon('grip', 'order-grip', 16));
          const badge = el('span', 'order-icon');
          badge.appendChild(ctx.icon(item.icon, null, 16));
          node.appendChild(badge);
          const text = el('span', 'order-text');
          text.appendChild(el('span', 'order-name', item.label));
          if (item.note) text.appendChild(el('span', 'order-note' + (item.muted ? ' muted' : ''), item.note));
          node.appendChild(text);
          if (row) row(node, item, index);

          node.addEventListener('keydown', (event) => {
            if (event.target !== node || !event.altKey) return;
            if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
            event.preventDefault();
            const to = index + (event.key === 'ArrowUp' ? -1 : 1);
            if (to < 0 || to >= items.length) return;
            move(index, to).then(() => refocus(item.id));
          });
          node.addEventListener('dragstart', (event) => {
            dragging = index;
            event.dataTransfer.setData(ROW_TYPE, name);
            event.dataTransfer.effectAllowed = 'move';
            node.classList.add('dragging');
          });
          node.addEventListener('dragend', () => {
            dragging = null;
            node.classList.remove('dragging');
            clearMarks();
          });
          node.addEventListener('dragover', (event) => {
            if (dragging === null || !event.dataTransfer.types.includes(ROW_TYPE) || dragging === index) return;
            event.preventDefault();
            event.dataTransfer.dropEffect = 'move';
            // Measured against the row itself: the event often fires on the
            // name or the icon, whose own offset would put the line wrong.
            const box = node.getBoundingClientRect();
            const after = event.clientY > box.top + box.height / 2;
            node.classList.toggle('drop-after', after);
            node.classList.toggle('drop-before', !after);
          });
          node.addEventListener('dragleave', () => node.classList.remove('drop-before', 'drop-after'));
          node.addEventListener('drop', (event) => {
            if (dragging === null || event.dataTransfer.getData(ROW_TYPE) !== name) return;
            event.preventDefault();
            const after = node.classList.contains('drop-after');
            clearMarks();
            const from = dragging;
            const to = order.dropIndex(from, index, after);
            if (to !== from) move(from, to);
          });
          list.appendChild(node);
        });
        return list;
      }

      function cardHead(card, title, resetLabel, isDefault, reset) {
        const head = el('div', 'card-head');
        head.appendChild(el('h2', null, title));
        const button = el('button', 'button small', resetLabel);
        button.type = 'button';
        button.disabled = isDefault;
        button.addEventListener('click', reset);
        head.appendChild(button);
        card.appendChild(head);
      }

      // ------------------------------------------------ sidebar

      function renderSidebar() {
        sidebar.textContent = '';
        const base = ctx.menu.screens();
        const ids = base.map((screen) => screen.id);
        const saved = ctx.menu.layout().sidebar;
        cardHead(sidebar, t().sidebarTitle, t().sidebarReset, order.isDefaultOrder(saved, ids), async () => {
          await ctx.menu.save('sidebar', null);
          renderSidebar();
        });
        const hint = el('p', 'settings-hint', t().sidebarHint);
        hint.id = 'settings-sidebar-hint';
        sidebar.appendChild(hint);

        const current = order.orderScreens(saved, ids);
        const items = current.map((id) => {
          const screen = base.find((entry) => entry.id === id);
          return { id, icon: screen.icon, label: s().nav[id] || id };
        });
        sidebar.appendChild(
          orderList({
            name: 'sidebar',
            label: t().sidebarTitle,
            hintId: hint.id,
            items,
            move: async (from, to) => {
              const next = order.move(current, from, to);
              await ctx.menu.save('sidebar', order.isDefaultOrder(next, ids) ? null : next);
              renderSidebar();
            },
          })
        );
      }

      // ------------------------------------------------ menu bar

      function trayItem(id) {
        if (id === 'folders') return { id, icon: 'folder', label: s().nav.folders, note: t().trayFolders };
        if (id === 'tunnel') {
          return {
            id,
            icon: 'share',
            label: s().other.tunnelMenu,
            note: tunnelInstalled ? t().trayTunnel : t().trayTunnelMissing,
            muted: !tunnelInstalled,
          };
        }
        const screen = id.slice(7);
        const found = ctx.menu.screens().find((entry) => entry.id === screen);
        return { id, icon: found ? found.icon : 'other', label: s().nav[screen] || screen, note: t().trayScreen };
      }

      function renderTray() {
        tray.textContent = '';
        const candidates = order.trayCandidates(ctx.menu.order());
        const saved = ctx.menu.layout().tray;
        const save = async (next) => {
          await ctx.menu.save('tray', order.isDefaultTray(next, candidates) ? null : next);
          renderTray();
        };
        cardHead(tray, t().trayTitle, t().trayReset, order.isDefaultTray(saved, candidates), () => save(null));
        const hint = el('p', 'settings-hint', t().trayHint);
        hint.id = 'settings-tray-hint';
        tray.appendChild(hint);

        const current = order.trayEntries(saved, candidates);
        const items = current.map((id) => {
          const item = trayItem(id);
          return { ...item, spoken: `${item.label}, ${item.note}` };
        });
        if (items.length === 0) {
          tray.appendChild(el('p', 'order-empty', t().trayEmpty));
        } else {
          tray.appendChild(
            orderList({
              name: 'tray',
              label: t().trayTitle,
              hintId: hint.id,
              items,
              row: (node, item) => {
                const label = ctx.format(t().trayRemove, { name: item.label });
                const remove = el('button', 'icon-button order-remove');
                remove.type = 'button';
                remove.title = label;
                remove.setAttribute('aria-label', label);
                remove.appendChild(ctx.icon('close', null, 15));
                remove.addEventListener('click', () => save(current.filter((id) => id !== item.id)));
                remove.addEventListener('mousedown', (event) => event.stopPropagation());
                node.appendChild(remove);
              },
              move: (from, to) => save(order.move(current, from, to)),
            })
          );
        }

        const foot = el('div', 'order-foot');
        const missing = candidates.filter((id) => !current.includes(id));
        const add = el('button', 'button small order-add');
        add.type = 'button';
        add.disabled = missing.length === 0;
        add.appendChild(ctx.icon('plus', null, 14));
        add.appendChild(el('span', null, t().trayAdd));
        add.setAttribute('aria-haspopup', 'menu');
        add.addEventListener('click', async () => {
          const box = add.getBoundingClientRect();
          const chosen = await window.turink.fileMenu(
            missing.map((id) => {
              const item = trayItem(id);
              return { id, label: id === 'folders' || id === 'tunnel' ? `${item.label} — ${item.note}` : item.label };
            }),
            { x: box.left, y: box.bottom + 4 }
          );
          if (chosen) save([...current, chosen]);
        });
        foot.appendChild(add);
        foot.appendChild(el('span', 'settings-hint', t().trayFixed));
        tray.appendChild(foot);
      }

      renderGeneral();
      renderSidebar();
      renderTray();

      // The tunnel may have been installed since the screen last asked.
      ctx.menu.refresh().then((layout) => {
        if (layout.tunnelInstalled === tunnelInstalled) return;
        tunnelInstalled = layout.tunnelInstalled;
        renderTray();
      });

      this.onLoginItem = renderGeneral;
    },
  });
})();
