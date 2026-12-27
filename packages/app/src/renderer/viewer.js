'use strict';

// The viewer window: one photo filling the window, the folder's other photos a
// key or a swipe away, videos and PDFs among them shown in place, and every control kept at the edges until the pointer
// goes there. Two to four photos can share the window to be compared. Selecting
// and moving to the Trash run the same images.* tasks as the Images screen.

(function () {
  const { el } = window.TurinkDom;
  const { icon } = window.TurinkIcons;
  const math = window.TurinkViewerMath;
  const wheel = window.TurinkWheel.createWheel();

  const ui = {
    port: document.getElementById('viewport'),
    photo: document.getElementById('photo'),
    media: document.getElementById('media'),
    compare: document.getElementById('compare'),
    badge: document.getElementById('badge'),
    name: document.getElementById('name'),
    top: document.getElementById('edge-top'),
    title: document.getElementById('title'),
    zoom: document.getElementById('zoom'),
    lock: document.getElementById('lock'),
    names: document.getElementById('names'),
    pair: document.getElementById('pair'),
    pick: document.getElementById('pick'),
    full: document.getElementById('full'),
    strip: document.getElementById('strip'),
    hud: document.getElementById('hud'),
  };

  const photos = window.TurinkPhotos;
  const thumbURL = (file) => `turink-thumb://t/${encodeURIComponent(file)}?s=128`;
  const format = (template, params) =>
    String(template || '').replace(/\{(\w+)\}/g, (m, k) => (params && params[k] !== undefined ? params[k] : m));
  const baseName = (file) => file.split('/').pop();
  // The same split as the core's formats table: anything not a video or a PDF
  // is a photo, since only those three reach the viewer.
  const VIDEO = ['mp4', 'mov', 'm4v', 'webm', 'avi', 'mkv'];
  const typeOf = (file) => {
    const ext = file.split('.').pop().toLowerCase();
    return VIDEO.includes(ext) ? 'video' : ext === 'pdf' ? 'pdf' : 'photo';
  };

  let t = {};
  let words = { files: {} };
  // The same Finder, clipboard and Share actions as the Images screen, with
  // its notices shown in the viewer's own heads-up label.
  const files = window.TurinkFileActions.create({ strings: () => words, toast: (text) => hud(text), format });
  let view = { wheel: 'nav', names: false };
  const state = {
    list: [],
    index: -1,
    photo: null, // the photo on screen, as TurinkPhotos.open answers
    pos: { scale: 1, cx: 0, cy: 0 },
    mode: 'fit',
    // Where the photo was before a comparison, kept until it is moved again,
    // so the sizes the window passes through on the way back do not shift it.
    held: null,
    keepZoom: false,
    picks: new Set(),
    lastTrash: null,
  };

  const current = () => state.list[state.index] || null;
  const port = () => ({ width: ui.port.clientWidth, height: ui.port.clientHeight });

  const compare = window.TurinkViewerCompare.create({
    layer: ui.compare,
    port,
    el,
    strings: () => t,
    format,
    nameTag,
    hud: (text) => hud(text),
    onReading: (reading) => (reading ? hud(t.reading, Infinity) : hideHud()),
    onChange: () => {
      if (!compare.active) return;
      ui.port.classList.toggle('grab', compare.grabbable);
      renderZoom();
    },
  });

  // ------------------------------------------------ drawing

  // A name whose middle gives way when there is no room for all of it.
  function cutName(name) {
    const [head, tail] = math.splitName(name);
    const cut = el('span', 'cut');
    if (head) cut.appendChild(el('span', 'cut-head', head));
    cut.appendChild(el('span', 'cut-tail', tail));
    return cut;
  }

  function nameTag(node, name, size) {
    node.textContent = '';
    node.appendChild(cutName(name));
    if (size) node.appendChild(el('span', 'name-size', size));
  }

  function render() {
    if (!state.photo) return;
    const { scale, cx, cy } = state.pos;
    const w = state.photo.width;
    const h = state.photo.height;
    ui.photo.style.transform = `translate(${cx - (w * scale) / 2}px, ${cy - (h * scale) / 2}px) scale(${scale})`;
    ui.photo.style.imageRendering = scale >= 3 ? 'pixelated' : 'auto';
    ui.port.classList.toggle('grab', math.larger(state.pos, state.photo, port()));
    renderZoom();
    sharpener.check(state.photo, scale);
  }

  // Puts a photo that has been read in the window, in place of the last one.
  function place(photo) {
    const { img } = photo;
    img.id = 'photo';
    img.className = 'photo';
    img.style.width = `${photo.width}px`;
    img.style.height = `${photo.height}px`;
    img.hidden = ui.photo.hidden;
    ui.photo.replaceWith(img);
    ui.photo = img;
    state.photo = photo;
  }

  const sharpener = photos.sharpener((photo, sharper) => {
    if (state.photo !== photo) return;
    place(sharper);
    render();
  });

  function setMode(mode, quiet) {
    if (!state.photo) return;
    state.held = null;
    state.mode = mode;
    state.pos = math.modeView(mode, state.photo, port());
    render();
    if (!quiet) hud(mode === 'fit' ? t.fitDone : mode === 'width' ? t.widthDone : t.actualDone);
  }

  function zoomAt(next, point, quiet) {
    if (!state.photo) return;
    state.held = null;
    state.pos = math.zoomAt(state.pos, next, point, state.photo, port());
    state.mode = math.modeOf(state.pos, state.photo, port());
    render();
    if (!quiet) hud(format(t.zoom, { percent: Math.round(state.pos.scale * 100) }));
  }

  function refit() {
    if (!state.photo) return;
    if (state.mode === 'fit' || state.mode === 'width') setMode(state.mode, true);
    else {
      state.pos = math.clamp(state.held || state.pos, state.photo, port());
      render();
    }
  }

  function renderZoom() {
    const percent = compare.active ? compare.percent : Math.round(state.pos.scale * 100);
    const mode = compare.active ? compare.mode : state.mode;
    ui.zoom.textContent = mode === 'fit' ? format(t.fit, { percent }) : mode === 'width' ? format(t.width, { percent }) : format(t.zoom, { percent });
  }

  function tool(button, name, title, on) {
    button.textContent = '';
    button.appendChild(icon(name, null, 15));
    button.title = title;
    button.classList.toggle('on', Boolean(on));
  }

  function renderChrome() {
    const file = current();
    if (!file) return;
    const comparing = compare.active;
    document.body.classList.toggle('comparing', comparing);
    ui.title.textContent = '';
    if (comparing) {
      const heading = format(t.compareTitle, { count: compare.files.length });
      ui.title.appendChild(el('b', null, heading));
      document.title = heading;
    } else {
      const name = el('b');
      name.appendChild(cutName(baseName(file)));
      ui.title.append(name, el('span', 'title-place', format(t.position, { index: state.index + 1, count: state.list.length })));
      const size = state.photo || state.media;
      if (size && size.width) ui.title.appendChild(el('span', 'title-size', `${size.width} × ${size.height}`));
      document.title = baseName(file);
    }
    ui.name.hidden = comparing || !view.names;
    nameTag(ui.name, baseName(file));

    tool(ui.lock, 'lock', t.keepZoom, state.keepZoom);
    tool(ui.names, 'tag', t.names, comparing ? compare.names : view.names);
    tool(ui.pair, 'compare', comparing ? t.compareLeave : t.compare, comparing);
    tool(ui.full, 'expand', t.fullScreen);

    const picked = state.picks.has(file);
    ui.pick.textContent = '';
    ui.pick.append(icon(picked ? 'check' : 'pick', null, 15), el('span', null, picked ? t.selected : t.select));
    ui.pick.classList.toggle('on', picked);
    ui.pick.title = `${picked ? t.selected : t.select} (P)`;

    ui.badge.textContent = '';
    if (picked) {
      const dot = el('span', 'pick-dot');
      dot.appendChild(icon('check', null, 15));
      ui.badge.appendChild(dot);
    }
    renderZoom();
    if (ui.strip.classList.contains('show')) renderStrip();
  }

  // The strip holds the photos around the current one rather than the whole
  // folder, which may run to thousands.
  function renderStrip() {
    ui.strip.textContent = '';
    const from = Math.max(0, state.index - 40);
    const to = Math.min(state.list.length, state.index + 41);
    for (let i = from; i < to; i += 1) {
      const file = state.list[i];
      const item = el('div', 'strip-item' + (i === state.index ? ' current' : ''));
      const img = el('img');
      img.alt = '';
      img.draggable = false;
      img.loading = 'lazy';
      img.src = thumbURL(file);
      item.appendChild(img);
      if (state.picks.has(file)) {
        const dot = el('span', 'pick-dot');
        dot.appendChild(icon('check', null, 9));
        item.appendChild(dot);
      }
      item.addEventListener('click', () => show(i));
      ui.strip.appendChild(item);
    }
    const here = ui.strip.querySelector('.current');
    if (here) here.scrollIntoView({ inline: 'center', block: 'nearest' });
  }

  let hudTimer = null;
  function hud(text, time = 900) {
    ui.hud.textContent = text;
    ui.hud.classList.add('show');
    clearTimeout(hudTimer);
    if (time !== Infinity) hudTimer = setTimeout(hideHud, time);
  }
  function hideHud() {
    clearTimeout(hudTimer);
    ui.hud.classList.remove('show');
  }

  // ------------------------------------------------ loading

  // The photo on screen and those either side are kept decoded, so turning the
  // page shows the next one without a wait.
  const ahead = new Map(); // file → the promise of its photo
  function prefetch() {
    const keep = new Set();
    for (const offset of [0, 1, -1, 2, -2]) {
      const file = state.list[state.index + offset];
      if (!file || typeOf(file) !== 'photo') continue;
      keep.add(file);
      if (!ahead.has(file)) {
        ahead.set(file, photos.open(file, photos.sideOf(port())));
      }
    }
    for (const file of ahead.keys()) if (!keep.has(file)) ahead.delete(file);
  }

  let loading = 0;

  function clearMedia() {
    for (const v of ui.media.querySelectorAll('video')) v.pause();
    ui.media.textContent = '';
    ui.media.hidden = true;
    ui.photo.hidden = false;
    document.body.classList.remove('media-mode');
  }

  // A video plays and a PDF scrolls in the window; zooming is the player's
  // and the PDF viewer's own business, so the photo controls step aside.
  function showMedia(index, file, token) {
    state.index = index;
    state.photo = null;
    ui.photo.hidden = true;
    sharpener.stop();
    ui.media.textContent = '';
    ui.media.hidden = false;
    document.body.classList.add('media-mode');
    if (typeOf(file) === 'pdf') {
      const pages = el('iframe');
      pages.src = `${photos.fileURL(file)}#toolbar=0&navpanes=0&view=FitH`;
      pages.title = baseName(file);
      ui.media.appendChild(pages);
      window.turink.viewerShown(file, 850, 1100);
    } else {
      const video = el('video');
      video.controls = true;
      video.autoplay = true;
      video.src = photos.fileURL(file);
      video.addEventListener('loadedmetadata', () => {
        if (token !== loading) return;
        state.media = { width: video.videoWidth, height: video.videoHeight };
        renderChrome();
        window.turink.viewerShown(file, video.videoWidth || 1280, video.videoHeight || 720);
      });
      // A codec Chromium does not carry, such as ProRes, gets its Quick Look
      // frame and the app macOS would use.
      video.addEventListener('error', () => {
        if (token !== loading) return;
        ui.media.textContent = '';
        const poster = el('img', 'poster');
        poster.src = `turink-thumb://t/${encodeURIComponent(file)}?s=1024`;
        const fallback = el('div', 'fallback');
        const open = el('button', null, t.openDefault);
        open.type = 'button';
        open.addEventListener('click', () => window.turink.openDefault(file));
        fallback.append(el('span', null, t.cannotPlay), open);
        ui.media.append(poster, fallback);
      });
      ui.media.appendChild(video);
    }
    state.media = null;
    renderChrome();
    prefetch();
  }

  async function show(index, { opening = false } = {}) {
    if (index < 0 || index >= state.list.length) return;
    const file = state.list[index];
    const token = ++loading;
    compare.finish();
    state.held = null;
    if (typeOf(file) !== 'photo') return showMedia(index, file, token);
    const keep = !opening && state.keepZoom && state.photo;
    if (!ahead.has(file)) ahead.set(file, photos.open(file, opening ? Math.max(photos.sideOf(port()), photos.openingSide()) : photos.sideOf(port())));
    const photo = await ahead.get(file);
    if (token !== loading) return;
    sharpener.stop();
    clearMedia();
    state.index = index;
    if (!photo) {
      ahead.delete(file);
      // Not the last photo under this one's name.
      state.photo = null;
      state.media = null;
      ui.photo.hidden = true;
      renderChrome();
      return hud(t.failed, SENTENCE);
    }
    place(photo);
    if (keep && (state.mode === 'free' || state.mode === 'actual')) {
      state.pos = math.clamp(state.pos, state.photo, port());
      render();
    } else {
      setMode(keep && state.mode === 'width' ? 'width' : 'fit', true);
    }
    renderChrome();
    // The main process sizes the window from the photo's own size; the photo is
    // fitted again when the window settles.
    window.turink.viewerShown(file, photo.width, photo.height);
    prefetch();
  }

  function step(delta) {
    const next = state.index + delta;
    if (next < 0) return hud(t.first);
    if (next >= state.list.length) return hud(t.last);
    show(next);
  }

  async function loadPicks() {
    const outcome = await window.turink.peekTask('images.selected', {});
    state.picks = new Set(outcome.ok ? outcome.result.images.map((image) => image.path) : []);
  }

  // ------------------------------------------------ comparing

  // A sentence takes longer to read than a percentage.
  const SENTENCE = 3200;

  function toggleCompare() {
    if (compare.pending) {
      if (!pendingFresh) compare.cancel();
    } else if (compare.active) leaveCompare();
    else startCompare();
  }

  let pendingFresh = false;
  async function startCompare() {
    const file = current();
    if (!file) return;
    // The Images screen may have changed the selection since.
    await loadPicks();
    if (file !== current() || compare.active || compare.pending) return;
    const isPhoto = (one) => typeOf(one) === 'photo';
    const found = math.compareTargets({
      picks: [...state.picks].filter(isPhoto),
      list: state.list.filter(isPhoto),
      current: isPhoto(file) ? file : null,
      from: 'viewer',
    });
    if (!found.files) return hud(found.reason === 'many' ? t.compareMany : t.compareFew, SENTENCE);
    showCompare(found.files, { stand: found.stand });
  }

  // fresh is a comparison asked for from the Images screen, which has no photo
  // on screen to begin from.
  async function showCompare(files, { stand = null, fresh = false } = {}) {
    pendingFresh = fresh;
    const main = fresh || !state.photo ? -1 : files.indexOf(current());
    if (!(await compare.begin(files, { main, from: state.pos, fresh }))) return;
    loading += 1;
    for (const v of ui.media.querySelectorAll('video')) v.pause();
    ui.photo.hidden = true;
    ui.media.hidden = true;
    if (ui.strip.classList.contains('show')) showEdges(ui.top.classList.contains('show'), false);
    renderChrome();
    const notes = [];
    if (stand) notes.push(stand === 'next' ? t.compareNext : t.comparePrevious);
    if (!compare.aligned()) notes.push(t.compareAlign);
    if (notes.length) hud(notes.join('\n'), SENTENCE + (notes.length - 1) * 1600);
  }

  // Back to one photo: the one that was on screen, or the first of those
  // compared when the Images screen asked for them.
  function leaveCompare() {
    const file = current();
    const { fresh } = compare;
    hideHud();
    if (typeOf(file) !== 'photo') {
      window.turink.viewerCompareEnd(file, null);
      compare.leave(-1, null, () => {
        ui.media.hidden = false;
      });
      return renderChrome();
    }
    const main = compare.files.indexOf(file);
    if (fresh) {
      const photo = compare.photoOf(file);
      if (!photo) {
        window.turink.viewerCompareEnd(file, null);
        compare.clear();
        return show(state.index, { opening: true });
      }
      clearMedia();
      ui.photo.hidden = true;
      // The one in the comparison stays there until it has grown into place.
      const img = photo.img.cloneNode();
      img.decode().catch(() => {});
      place({ ...photo, img });
      setMode('fit', true);
    } else state.held = state.pos;
    window.turink.viewerCompareEnd(file, state.photo);
    compare.leave(main, () => state.pos, () => {
      ui.photo.hidden = !state.photo;
      refit();
    });
    refit();
    renderChrome();
    prefetch();
  }

  // On in every window until turned off; the names over compared photos come
  // back with the next comparison.
  async function toggleNames() {
    if (compare.active) compare.toggleNames();
    else {
      view = await window.turink.setImagesView({ names: !view.names });
      hud(view.names ? t.namesOn : t.namesOff);
    }
    renderChrome();
  }

  // ------------------------------------------------ actions

  let selecting = Promise.resolve();
  function togglePick(file = current()) {
    if (!file) return;
    const off = state.picks.has(file);
    selecting = selecting
      .then(() => window.turink.peekTask('images.select', { paths: [file], off }))
      .then(async (outcome) => {
        if (!outcome.ok) return hud(outcome.error.message);
        await loadPicks();
        renderChrome();
        hud(off ? t.selectedOff : t.selectedOn);
      })
      .catch(() => {});
  }

  // ⌘⌫ is its own confirmation, as it is in Finder, and ⌘Z puts the photo back.
  async function trash() {
    const file = current();
    if (!file) return;
    let outcome = await window.turink.runTask('images.trash', { paths: [file] });
    if (!outcome.ok && outcome.error.code === 'NEEDS_CONFIRM' && outcome.plan) {
      outcome = await window.turink.runTask('images.trash', { paths: [file] }, outcome.plan.hash);
    }
    if (!outcome.ok) return hud(outcome.error.message);
    state.lastTrash = { runId: outcome.runId, file, index: state.index };
    state.list.splice(state.index, 1);
    ahead.delete(file);
    hud(t.trashed);
    if (state.list.length === 0) return window.turink.closeViewer();
    show(Math.min(state.index, state.list.length - 1));
  }

  async function undoTrash() {
    const last = state.lastTrash;
    if (!last) return;
    state.lastTrash = null;
    const outcome = await window.turink.runTask('images.restore', { run: last.runId });
    if (!outcome.ok) return hud(outcome.error.message);
    state.list.splice(last.index, 0, last.file);
    show(last.index);
    hud(t.restored);
  }

  function toggleKeepZoom() {
    state.keepZoom = !state.keepZoom;
    renderChrome();
    hud(state.keepZoom ? t.keepZoomOn : t.keepZoomOff);
  }

  async function toggleFullScreen() {
    const full = await window.turink.viewerFullScreen();
    hideEdges();
    if (!full && compare.active) compare.refitWindow();
  }

  // ------------------------------------------------ edges

  let edgeTimer = null;
  function showEdges(top, bottom) {
    clearTimeout(edgeTimer);
    bottom = bottom && !compare.active;
    document.body.classList.toggle('edge', top);
    if (top !== ui.top.classList.contains('show')) window.turink.viewerChrome(top);
    ui.top.classList.toggle('show', top);
    const wasBottom = ui.strip.classList.contains('show');
    ui.strip.classList.toggle('show', bottom);
    if (bottom && !wasBottom) renderStrip();
  }
  function hideEdges() {
    showEdges(false, false);
  }

  // An edge appears when the pointer comes close and goes only once it has
  // moved clearly away, so hovering on the boundary cannot make it flicker.
  const TOP_SHOW = 52;
  const TOP_HIDE = 80;
  const BOTTOM_SHOW = 96;
  const BOTTOM_HIDE = 124;
  let lastY = Infinity;

  document.addEventListener('mousemove', (e) => {
    const y = e.clientY;
    lastY = y;
    const height = window.innerHeight;
    const top = y < (ui.top.classList.contains('show') ? TOP_HIDE : TOP_SHOW);
    const bottom = height > 260 && y > height - (ui.strip.classList.contains('show') ? BOTTOM_HIDE : BOTTOM_SHOW);
    if (top || bottom) showEdges(top, bottom);
    else if (ui.top.classList.contains('show') || ui.strip.classList.contains('show')) {
      clearTimeout(edgeTimer);
      edgeTimer = setTimeout(hideEdges, 250);
    }
  });
  // Over the top bar macOS takes the pointer to drag the window, and the page
  // is told the pointer left. That is no reason to hide the bar it is on, which
  // would hand the pointer back and show the bar again in a loop.
  document.addEventListener('mouseleave', () => {
    if (lastY > TOP_HIDE) hideEdges();
  });
  window.addEventListener('blur', hideEdges);

  // ------------------------------------------------ pointer and keys

  ui.port.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      if (compare.active) return compare.onWheel(e, wheel.interpret);
      if (!state.photo) {
        const file = current();
        if (!file || typeOf(file) !== 'video') return;
        const intent = wheel.interpret(e, { zoomed: false, wheel: 'nav' }, performance.now());
        if (intent.type === 'page') step(intent.step);
        return;
      }
      const r = ui.port.getBoundingClientRect();
      const point = { x: e.clientX - r.left, y: e.clientY - r.top };
      const zoomed = math.larger(state.pos, state.photo, port());
      const intent = wheel.interpret(e, { zoomed, wheel: view.wheel }, performance.now());
      if (intent.type === 'zoom') zoomAt(state.pos.scale * intent.factor, point);
      else if (intent.type === 'pan') {
        state.held = null;
        state.pos = math.pan(state.pos, intent.dx, intent.dy, state.photo, port());
        state.mode = 'free';
        render();
      } else if (intent.type === 'page') step(intent.step);
    },
    { passive: false }
  );

  ui.port.addEventListener('dblclick', (e) => {
    if (compare.active) return compare.onDoubleClick(e);
    if (!state.photo) return;
    if (state.mode !== 'fit') return setMode('fit');
    const r = ui.port.getBoundingClientRect();
    zoomAt(1, { x: e.clientX - r.left, y: e.clientY - r.top }, true);
    hud(t.actualDone);
  });

  ui.port.addEventListener('mousedown', (e) => {
    if (e.button !== 0 || (!state.photo && !compare.active)) return;
    const startX = e.clientX;
    const startY = e.clientY;
    const start = state.pos;
    const drag = compare.active ? compare.onMouseDown(e) : null;
    if (compare.active && !drag) return;
    ui.port.classList.add('grabbing');
    const move = (m) => {
      if (drag) return drag(m.clientX - startX, m.clientY - startY);
      state.held = null;
      state.pos = math.pan(start, m.clientX - startX, m.clientY - startY, state.photo, port());
      if (math.larger(state.pos, state.photo, port())) state.mode = 'free';
      render();
    };
    const up = () => {
      ui.port.classList.remove('grabbing');
      document.removeEventListener('mousemove', move);
      document.removeEventListener('mouseup', up);
    };
    document.addEventListener('mousemove', move);
    document.addEventListener('mouseup', up);
  });

  ui.zoom.addEventListener('click', () => {
    if (compare.active) compare.setMode(compare.mode === 'fit' ? 'actual' : 'fit');
    else setMode(state.mode === 'fit' ? 'actual' : 'fit');
  });
  ui.names.addEventListener('click', toggleNames);
  ui.pair.addEventListener('click', toggleCompare);
  ui.lock.addEventListener('click', toggleKeepZoom);
  ui.pick.addEventListener('click', () => togglePick());

  // Right-clicking the photo offers what can be done with the file itself.
  document.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    if (compare.active) {
      const under = compare.fileAt(e.clientX, e.clientY);
      // The shortcuts would not know which photo is meant, so none are shown.
      if (!under) return;
      files.menu({
        kind: 'file',
        paths: [under],
        picked: state.picks.has(under),
        keys: false,
        handlers: { openDefault: () => window.turink.openDefault(under), pick: () => togglePick(under) },
      });
      return;
    }
    const file = current();
    if (!file) return;
    files.menu({
      kind: 'file',
      paths: [file],
      picked: state.picks.has(file),
      handlers: {
        openDefault: () => window.turink.openDefault(file),
        pick: () => togglePick(file),
        trash,
      },
    });
  });
  ui.full.addEventListener('click', toggleFullScreen);

  document.addEventListener('keydown', (e) => {
    const k = e.key;
    // Letter shortcuts are read by key position, because with a Korean input
    // source the P key reports "ㅔ" rather than "p".
    const code = e.code;
    if (compare.active || compare.pending) {
      if (compareKey(e)) e.preventDefault();
      return;
    }
    const center = { x: port().width / 2, y: port().height / 2 };
    if (e.metaKey && e.altKey && code === 'KeyC') {
      if (current()) files.copyPath([current()]);
    } else if (e.metaKey && code === 'KeyC') {
      if (current()) files.copy([current()]);
    } else if (e.metaKey && e.altKey && code === 'KeyR') {
      if (current()) files.reveal([current()]);
    } else if (e.metaKey && k === 'Backspace') trash();
    else if (e.metaKey && code === 'KeyZ') undoTrash();
    else if (e.metaKey && (k === '=' || k === '+')) zoomAt(state.pos.scale * 1.25, center);
    else if (e.metaKey && k === '-') zoomAt(state.pos.scale / 1.25, center);
    else if (e.metaKey) return;
    else if (k === ' ' && current() && typeOf(current()) === 'video' && ui.media.querySelector('video')) {
      const video = ui.media.querySelector('video');
      if (video.paused) video.play();
      else video.pause();
    } else if (k === 'Escape' || k === ' ') window.turink.closeViewer();
    else if (k === 'ArrowRight' || k === 'PageDown') step(1);
    else if (k === 'ArrowLeft' || k === 'PageUp') step(-1);
    else if (k === 'Home') show(0);
    else if (k === 'End') show(state.list.length - 1);
    else if (k === '1') setMode('fit');
    else if (k === '2') setMode('width');
    else if (k === '0') setMode('actual');
    else if (k === '=' || k === '+') zoomAt(state.pos.scale * 1.25, center);
    else if (k === '-') zoomAt(state.pos.scale / 1.25, center);
    else if (code === 'KeyL') toggleKeepZoom();
    else if (code === 'KeyP') togglePick();
    else if (code === 'KeyF') toggleFullScreen();
    else if (code === 'KeyN' && plain(e)) toggleNames();
    else if (code === 'KeyC' && plain(e)) toggleCompare();
    else return;
    e.preventDefault();
  });

  // A key held down would switch back and forth.
  const plain = (e) => !e.metaKey && !e.ctrlKey && !e.altKey && !e.repeat;

  // There is no list to page through while comparing, and what acts on one
  // file has no single photo to act on, so those keys are left alone.
  function compareKey(e) {
    const { key: k, code } = e;
    if (k === ' ') window.turink.closeViewer();
    else if (k === 'Escape') {
      if (compare.pending ? pendingFresh : compare.fresh) window.turink.closeViewer();
      else toggleCompare();
    } else if (code === 'KeyC' && plain(e)) toggleCompare();
    else if (compare.pending) return false;
    else if (k === '=' || k === '+') compare.zoom(1.25);
    else if (k === '-') compare.zoom(1 / 1.25);
    else if (e.metaKey) return false;
    else if (k === '1') compare.setMode('fit');
    else if (k === '0') compare.setMode('actual');
    else if (code === 'KeyF') toggleFullScreen();
    else if (code === 'KeyN' && plain(e)) toggleNames();
    else return false;
    return true;
  }

  window.addEventListener('resize', () => {
    if (!compare.active) refit();
    if (compare.active || compare.leaving) compare.resize();
  });

  // ------------------------------------------------ start

  window.turink.onViewerLoad(async ({ file, list, compare: asked }) => {
    state.list = list && list.length ? list.slice() : [file];
    // Photos picked in other folders are not in the list to page through, so
    // they become a list of their own.
    if (asked && !state.list.includes(file)) state.list = asked.files.slice();
    state.lastTrash = null;
    compare.cancel();
    await loadPicks();
    const index = Math.max(0, state.list.indexOf(file));
    if (!asked) return show(index, { opening: true });
    loading += 1;
    state.index = index;
    showCompare(asked.files, { stand: asked.stand, fresh: true });
  });
  window.turink.onImagesView((next) => {
    view = next;
    renderChrome();
  });

  (async () => {
    const strings = await window.turink.strings();
    t = strings.ui.viewer;
    words = strings.ui;
    document.documentElement.lang = strings.locale;
    view = await window.turink.imagesView();
    ui.zoom.title = t.fitDone;
    // A photo may have arrived before the words for its labels.
    if (current()) renderChrome();
  })();
})();
