'use strict';

// Installed applications, their removal and its undo on one screen. The list
// is apps.list; what a removal would take with it is only known once the core
// computes the plan, so the confirmation shows it grouped by application.

(function () {
  const screens = (window.TurinkScreens = window.TurinkScreens || []);

  const tilde = (target) => target.replace(/^\/Users\/[^/]+\//, '~/');

  screens.push({
    id: 'apps',
    icon: 'apps',
    tasks: ['apps.list', 'apps.uninstall', 'apps.restore', 'apps.cleanup'],

    mount(root, ctx) {
      const { el, icon, s, format, formatBytes } = ctx;
      const t = () => s().apps;

      const state = {
        apps: [],
        leftovers: [],
        access: null,
        query: '',
        selected: new Set(),
        keepData: false,
        recent: [],
        loaded: false,
      };
      const icons = new Map();

      root.appendChild(ctx.header(s().nav.apps, t().subtitle));

      const pendingCard = el('section', 'card pending-card');
      pendingCard.hidden = true;
      const listCard = el('section', 'card list-card');
      const bar = el('section', 'sticky-bar');
      const recent = el('section', 'card recent-card');
      root.append(pendingCard, listCard, bar, recent);

      const toolbar = el('div', 'list-toolbar');
      const search = el('label', 'search');
      search.appendChild(icon('search', null, 15));
      const field = document.createElement('input');
      field.type = 'search';
      field.placeholder = t().search;
      field.addEventListener('input', () => {
        state.query = field.value.trim().toLowerCase();
        renderRows();
      });
      search.appendChild(field);
      const count = el('span', 'muted');
      const refresh = el('button', 'icon-button');
      refresh.type = 'button';
      refresh.title = t().refresh;
      refresh.setAttribute('aria-label', t().refresh);
      refresh.appendChild(icon('refresh', null, 16));
      refresh.addEventListener('click', () => {
        load({ spin: true });
        refreshAccess();
      });
      const end = el('div', 'toolbar-end');
      end.append(count, refresh);
      toolbar.append(search, end);
      const rows = el('div', 'rows');
      listCard.append(toolbar, rows);

      // ------------------------------------------------ data

      // Whether an app is running, and what is left to clean up, change
      // outside this window, so the list is read again whenever the screen is
      // opened, the window comes back to the front or the refresh button is
      // pressed. Only the latest read is shown when several overlap.
      //
      // A read takes a fraction of a second, too short to see. When the
      // button asked for it, the icon turns for at least one full turn and
      // stops at the end of a turn, so the press visibly registers.
      let reading = 0;
      const SPIN_MS = 1000;
      async function load({ spin = false } = {}) {
        const ticket = ++reading;
        const started = performance.now();
        refresh.classList.add('busy');
        const outcome = await ctx.peek('apps.list');
        if (ticket !== reading) return;
        // The list updates at once; only the icon waits for its turn to end.
        const elapsed = performance.now() - started;
        const settle = spin ? Math.max(1, Math.ceil(elapsed / SPIN_MS)) * SPIN_MS - elapsed : 0;
        setTimeout(() => {
          if (ticket === reading) refresh.classList.remove('busy');
        }, settle);
        state.loaded = true;
        if (!outcome.ok) return;
        state.apps = outcome.result.apps;
        state.leftovers = outcome.result.leftovers || [];
        renderPending();
        const paths = new Set(
          state.apps.filter((app) => !app.running && !(app.cloudStorage || []).length).map((app) => app.path)
        );
        for (const chosen of [...state.selected]) if (!paths.has(chosen)) state.selected.delete(chosen);
        renderRows();
        renderBar();
      }

      // Removals and the cleanups that finished them are undone the same way,
      // so they share one list, newest first.
      async function loadRecent() {
        const [removals, cleanups] = await Promise.all([
          window.turink.listUndoable('apps.uninstall'),
          window.turink.listUndoable('apps.cleanup'),
        ]);
        const marked = cleanups.map((entry) => ({ ...entry, cleanup: true }));
        state.recent = [...removals, ...marked].sort((a, b) => (a.startedAt < b.startedAt ? 1 : -1)).slice(0, 8);
        renderRecent();
      }

      // ------------------------------------------------ access

      // Whether Turink Toys may move the folders macOS protects, asked again
      // whenever the window comes back to the front, which is when a person
      // returns from System Settings. Every view that depends on it registers
      // a refresher, so an open confirmation updates in place.
      const refreshers = new Set();

      async function refreshAccess() {
        state.access = await window.turink.fullDiskAccess();
        renderPending();
        for (const refresh of refreshers) refresh();
      }

      const onFocus = () => {
        load();
        refreshAccess();
      };
      window.addEventListener('focus', onFocus);
      this.unmount = () => window.removeEventListener('focus', onFocus);

      function openAccessSettings() {
        window.turink.openSettings('fullDisk');
      }

      // The notice inside a confirmation that holds protected folders while
      // access is missing. It turns into a confirmation once access is found.
      function accessBox(count, textKey) {
        const box = el('div', 'access-box');
        const draw = () => {
          box.textContent = '';
          if (state.access === true) {
            box.className = 'access-box granted';
            box.appendChild(el('p', 'access-text', t().accessGranted));
            return;
          }
          box.className = 'access-box';
          box.appendChild(el('p', 'access-title', t().accessTitle));
          box.appendChild(el('p', 'access-text', format(t()[textKey], { count })));
          const open = el('button', 'button small primary', t().accessOpen);
          open.type = 'button';
          open.addEventListener('click', openAccessSettings);
          box.appendChild(open);
          box.appendChild(el('p', 'access-hint', t().accessHint));
        };
        draw();
        return { node: box, draw };
      }

      // Opens a confirmation whose body may carry the access notice, keeping
      // the notice current while the sheet is open.
      async function confirmPlan(plan, title, textKey) {
        const body = planBody(plan);
        let notice = null;
        if (plan.needsFullDiskAccess) {
          state.access = false;
          notice = accessBox(plan.items.filter((item) => item.protected).length, textKey);
          body.prepend(notice.node);
          refreshers.add(notice.draw);
        }
        try {
          return await ctx.sheet.open({
            title,
            message: `${t().confirmMessage}\n${format(plan.sizeUnknown ? t().totalSizeAtLeast : t().totalSize, {
              size: formatBytes(plan.bytes || 0),
            })}`,
            body,
            accept: s().moveToTrash,
            tone: 'danger',
            wide: true,
          });
        } finally {
          if (notice) refreshers.delete(notice.draw);
        }
      }

      // ------------------------------------------------ unfinished cleanups

      function renderPending() {
        pendingCard.textContent = '';
        pendingCard.hidden = state.leftovers.length === 0;
        if (pendingCard.hidden) return;

        pendingCard.appendChild(el('h2', null, t().pendingCardTitle));
        pendingCard.appendChild(el('p', 'pending-note', t().pendingCardNote));

        const byApp = new Map();
        for (const item of state.leftovers) {
          if (!byApp.has(item.app)) byApp.set(item.app, []);
          byApp.get(item.app).push(item);
        }

        const list = el('div', 'rows');
        for (const [name, items] of byApp) {
          const line = el('div', 'row');
          line.appendChild(icon('apps', 'row-icon'));
          const text = el('div', 'row-text');
          text.appendChild(el('span', 'row-title', name));
          const since = items.map((item) => item.since).sort()[0];
          text.appendChild(
            el('span', 'row-note', format(t().pendingRow, { count: items.length, when: ctx.relativeTime(since) }))
          );
          text.appendChild(el('span', 'row-note pending-paths', items.map((item) => tilde(item.path)).join('\n')));
          line.appendChild(text);
          const paths = items.map((item) => item.path);
          const reveal = el('button', 'button small', t().reveal);
          reveal.type = 'button';
          reveal.addEventListener('click', () => window.turink.revealFiles(paths));
          const finish = el('button', 'button small primary', t().pendingFinish);
          finish.type = 'button';
          finish.addEventListener('click', () => finishCleanup(paths));
          line.append(reveal, finish);
          list.appendChild(line);
        }
        pendingCard.appendChild(list);

        // Only folders macOS protects need the access; others just need retrying.
        if (state.access === false && state.leftovers.some((item) => item.protected)) {
          const need = el('div', 'pending-access');
          need.appendChild(el('span', null, t().accessCard));
          const open = el('button', 'button small', t().accessOpen);
          open.type = 'button';
          open.addEventListener('click', openAccessSettings);
          need.appendChild(open);
          pendingCard.appendChild(need);
        }
      }

      async function finishCleanup(paths) {
        const outcome = await ctx.run('apps.cleanup', { paths }, {
          confirm: (plan) => confirmPlan(plan, t().cleanupTitle, 'accessTextCleanup'),
        });
        load();
        loadRecent();
        if (outcome.ok) explainPending((outcome.result.failed || []).map((item) => item.path), false);
      }

      function appIcon(appPath) {
        const img = document.createElement('img');
        img.className = 'app-icon';
        img.alt = '';
        const known = icons.get(appPath);
        if (known) img.src = known;
        else {
          window.turink.appIcon(appPath).then((url) => {
            if (!url) return;
            icons.set(appPath, url);
            img.src = url;
          });
        }
        return img;
      }

      // ------------------------------------------------ list

      function renderRows() {
        rows.textContent = '';
        const shown = state.apps.filter(
          (app) =>
            !state.query ||
            app.name.toLowerCase().includes(state.query) ||
            (app.bundleId || '').toLowerCase().includes(state.query)
        );
        count.textContent = state.loaded ? format(t().count, { count: state.apps.length }) : '';

        if (state.loaded && shown.length === 0) {
          rows.appendChild(el('p', 'empty', t().noMatch));
          return;
        }

        for (const app of shown) {
          // A cloud account has to be disconnected in the app before removal,
          // so such an app is held back the same way a running one is.
          const cloud = (app.cloudStorage || []).length > 0;
          const blocked = app.running || cloud;
          const row = el('label', 'row' + (blocked ? ' disabled' : ''));
          const box = document.createElement('input');
          box.type = 'checkbox';
          box.disabled = blocked;
          box.checked = state.selected.has(app.path);
          box.addEventListener('change', () => {
            if (box.checked) state.selected.add(app.path);
            else state.selected.delete(app.path);
            renderBar();
          });
          row.append(box, appIcon(app.path));

          const text = el('div', 'row-text');
          const title = el('div', 'row-title');
          title.appendChild(el('span', null, app.name));
          if (app.version) title.appendChild(el('span', 'version', app.version));
          if (app.running) title.appendChild(el('span', 'badge', t().running));
          if (cloud) title.appendChild(el('span', 'badge', t().cloudConnected));
          text.appendChild(title);
          const note = app.running ? t().runningNote : cloud ? t().cloudNote : tilde(app.path);
          text.appendChild(el('span', 'row-note', note));
          row.appendChild(text);
          rows.appendChild(row);
        }
      }

      // ------------------------------------------------ action bar

      function input() {
        return { apps: [...state.selected], keepData: state.keepData };
      }

      function renderBar() {
        bar.textContent = '';
        const chosen = state.selected.size;
        bar.appendChild(
          el('span', 'bar-summary', chosen === 0 ? t().nothingSelected : format(t().selection, { count: chosen }))
        );
        const keep = el('label', 'check subtle');
        const box = document.createElement('input');
        box.type = 'checkbox';
        box.checked = state.keepData;
        box.addEventListener('change', () => (state.keepData = box.checked));
        keep.append(box, el('span', null, t().keepData));
        bar.appendChild(keep);
        bar.appendChild(ctx.commandButton(() => (chosen ? ctx.command('apps.uninstall', input()) : '')));
        const go = el('button', 'button danger', t().remove);
        go.type = 'button';
        go.disabled = chosen === 0;
        go.addEventListener('click', remove);
        bar.appendChild(go);
      }

      const sizeText = (item) => (item.sizeUnknown ? t().sizeUnknown : item.bytes ? formatBytes(item.bytes) : '');

      function planBody(plan) {
        const body = el('div', 'plan-body');
        const list = el('div', 'plan-list');
        for (const item of plan.items) {
          // Not plain "app": that class lays out the whole window.
          const line = el('div', 'plan-row' + (item.kind === 'app' ? ' is-app' : ''));
          if (item.kind === 'app') line.appendChild(appIcon(item.path));
          const text = el('div', 'plan-text');
          if (item.kind === 'app') {
            text.appendChild(el('span', 'plan-name', item.app));
            text.appendChild(el('span', 'plan-path', tilde(item.path)));
          } else {
            const name = el('span', 'plan-path');
            name.textContent = tilde(item.path).replace(/^~\/Library\//, '');
            text.appendChild(name);
            if (item.basis === 'name') text.appendChild(el('span', 'badge warn', t().nameOnly));
            if (item.protected) text.appendChild(el('span', 'badge', t().protectedBadge));
          }
          line.appendChild(text);
          line.appendChild(el('span', 'plan-size', sizeText(item)));
          list.appendChild(line);
        }
        body.appendChild(list);

        const guarded = plan.items.filter((item) => item.protected).length;
        // Without access the notice above the list says more than this note.
        if (guarded > 0 && !plan.needsFullDiskAccess) {
          body.appendChild(el('p', 'plan-note', format(t().protectedNote, { count: guarded })));
        }

        // Folders another app of the same vendor also declares stay where they
        // are; they are shown so the person knows they were considered.
        const kept = plan.kept || [];
        if (kept.length > 0) {
          body.appendChild(el('h3', 'plan-heading', t().keptTitle));
          const keptList = el('div', 'plan-list kept');
          for (const entry of kept) {
            const line = el('div', 'plan-row');
            const text = el('div', 'plan-text');
            text.appendChild(el('span', 'plan-path', tilde(entry.path).replace(/^~\/Library\//, '')));
            text.appendChild(el('span', 'plan-shared', format(t().sharedWith, { apps: sharedNames(entry.sharedWith) })));
            line.appendChild(text);
            keptList.appendChild(line);
          }
          body.appendChild(keptList);
        }
        return body;
      }

      function sharedNames(names) {
        const list = names || [];
        if (list.length <= 2) return list.join(', ');
        return format(t().sharedWithMore, { first: list.slice(0, 2).join(', '), count: list.length - 2 });
      }

      async function remove() {
        const outcome = await ctx.run('apps.uninstall', input(), {
          confirm: (plan) => confirmPlan(plan, t().confirmTitle, 'accessText'),
        });
        if (!outcome.ok) return;
        state.selected.clear();
        renderBar();
        load();
        loadRecent();
        explainPending(outcome.result.pending || [], true);
      }

      // Data folders that could not be moved stay on the pending list. The
      // notice leads with what did happen, the app going to the Trash, so a
      // partial run is not read as a failed one, then says where the folders
      // are kept and how to finish. Without access, the way forward is to
      // grant it; with access, it is the folders themselves.
      async function explainPending(paths, removed) {
        if (paths.length === 0) return;
        await refreshAccess();
        const missing = state.access === false;
        const accepted = await ctx.sheet.open({
          title: format(removed ? t().pendingTitleRemoved : t().pendingTitle, { count: paths.length }),
          message: missing ? t().pendingMessage : t().pendingMessageAccess,
          detail: paths.map(tilde).join('\n'),
          accept: missing ? t().accessOpen : t().reveal,
          cancel: t().close,
          wide: true,
        });
        if (!accepted) return;
        if (missing) openAccessSettings();
        else window.turink.revealFiles(paths);
      }

      // ------------------------------------------------ recent

      function renderRecent() {
        recent.textContent = '';
        recent.appendChild(el('h2', null, t().recent));
        if (state.recent.length === 0) {
          recent.appendChild(el('p', 'empty', t().noRecent));
          return;
        }
        const list = el('div', 'rows');
        for (const entry of state.recent) {
          const row = el('div', 'row');
          row.appendChild(icon('undo', 'row-icon'));
          const text = el('div', 'row-text');
          const names = (entry.apps || []).join(', ');
          text.appendChild(el('span', 'row-title', entry.cleanup ? format(t().recentCleanup, { apps: names }) : names));
          text.appendChild(el('span', 'row-note', `${ctx.relativeTime(entry.startedAt)} · ${formatBytes(entry.bytes)}`));
          row.appendChild(text);
          const back = el('button', 'button small', t().putBack);
          back.type = 'button';
          back.addEventListener('click', async () => {
            back.disabled = true;
            const outcome = await ctx.run('apps.restore', { run: entry.run });
            back.disabled = false;
            if (outcome.ok) {
              load();
              loadRecent();
            }
          });
          row.appendChild(back);
          list.appendChild(row);
        }
        recent.appendChild(list);
      }

      renderRows();
      renderBar();
      renderRecent();
      load();
      loadRecent();
      refreshAccess();
    },
  });
})();
