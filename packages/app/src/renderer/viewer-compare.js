'use strict';

// Two to four photos in one window, zoomed and moved together. The viewer
// decides which photos and when; this module reads them, draws them in their
// cells and turns pointer input into changes of the shared view. Where things
// go is worked out in viewer-math.js.

(function () {
  const math = window.TurinkViewerMath;
  const source = window.TurinkPhotos;

  // How long the photo on screen takes to reach its cell or to come back, and
  // photos take to trade places when the arrangement changes.
  const MOVE = 340;
  // Reading that is over sooner than this is not worth announcing.
  const PATIENCE = 300;
  // Wheel events closer together than this belong to one gesture, which keeps
  // to the photos it began on while it runs out.
  const GESTURE_GAP = 180;

  const sizesOf = (photos) => photos.map((photo) => photo && { width: photo.width, height: photo.height });
  const ease = (p) => (p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2);
  const mix = (a, b, p) => a + (b - a) * p;
  const mixRect = (a, b, p) => ({
    x: mix(a.x, b.x, p),
    y: mix(a.y, b.y, p),
    width: mix(a.width, b.width, p),
    height: mix(a.height, b.height, p),
  });
  const calm = window.matchMedia('(prefers-reduced-motion: reduce)');
  const duration = () => (calm.matches ? 0 : MOVE);

  // deps: { layer, port, el, strings, format, nameTag, hud, onReading, onChange }
  function create(deps) {
    const { layer, port, el } = deps;
    let on = null; // the comparison on screen
    let leaving = null; // one on its way back to a single photo
    let pending = 0;
    let turn = 0;

    // ------------------------------------------------ reading

    // from is how the main photo is shown now, { scale, cx, cy } from the
    // centre of the window, when it is to move into its cell. Resolves to
    // false when something else was asked for in the meantime.
    async function begin(files, { main = -1, from = null, fresh = false } = {}) {
      const mine = ++turn;
      pending = mine;
      const slow = setTimeout(() => {
        if (fresh) window.turink.viewerWaiting();
        deps.onReading(true);
      }, PATIENCE);
      const photos = await Promise.all(files.map((file) => source.open(file, source.sideOf(port()))));
      const window_ = mine === turn ? await window.turink.viewerCompare(sizesOf(photos), fresh) : null;
      clearTimeout(slow);
      if (mine !== turn) return false;
      pending = 0;
      deps.onReading(false);
      finish();

      const labels = math.labelsOf(files);
      const items = files.map((file, i) => item(file, labels[i], photos[i]));
      const moves = Boolean(from && main !== -1 && photos[main] && duration());
      // Set before the cells are first drawn, so the others start out unseen
      // instead of fading away.
      layer.classList.toggle('moving', moves);
      if (moves) items[main].box.classList.add('main');
      layer.append(...items.map((it) => it.box));
      layer.hidden = false;
      layer.classList.remove('nameless');
      const layout = window_ ? window_.layout : math.pickLayout(photos, port());
      const cell = math.cellsOf(layout, files.length, port())[0];
      on = { files, photos, items, layout, cell, fresh, view: math.startCompare(photos, cell), names: true, main, move: null, coming: window_ };
      if (moves) on.move = { kind: 'enter', from, start: performance.now() };
      draw();
      if (!on.move) arrange();
      return true;
    }

    function dress({ img, width, height }) {
      img.className = 'photo';
      img.style.width = `${width}px`;
      img.style.height = `${height}px`;
      return img;
    }

    function item(file, label, photo) {
      const box = el('div', 'cell');
      const tag = el('div', 'name-tag');
      deps.nameTag(tag, label, photo ? `${photo.width} × ${photo.height}` : '');
      if (photo) {
        box.append(dress(photo), tag);
      } else {
        box.append(el('div', 'cell-failed', deps.strings().failed), tag);
      }
      return { box, sharpener: source.sharpener(sharpen) };
    }

    function sharpen(photo, sharper) {
      const i = on ? on.photos.indexOf(photo) : -1;
      if (i === -1) return;
      photo.img.replaceWith(dress(sharper));
      on.photos[i] = sharper;
      draw();
    }

    function cancel() {
      if (!pending) return;
      turn += 1;
      pending = 0;
      deps.onReading(false);
    }

    // ------------------------------------------------ drawing

    function put(it, photo, rect, at, sharp) {
      const { style } = it.box;
      style.left = `${rect.x}px`;
      style.top = `${rect.y}px`;
      style.width = `${rect.width}px`;
      style.height = `${rect.height}px`;
      it.box.classList.toggle('at-top', rect.y < 44);
      if (!photo) return;
      const { img } = photo;
      const x = rect.width / 2 + at.cx - (photo.width * at.scale) / 2;
      const y = rect.height / 2 + at.cy - (photo.height * at.scale) / 2;
      img.style.transform = `translate(${x}px, ${y}px) scale(${at.scale})`;
      img.style.imageRendering = sharp ? 'pixelated' : 'auto';
    }

    const whole = () => ({ x: 0, y: 0, ...port() });
    const mixView = (a, b, p) => ({ scale: mix(a.scale, b.scale, p), cx: mix(a.cx, b.cx, p), cy: mix(a.cy, b.cy, p) });

    let frame = 0;
    function draw() {
      cancelAnimationFrame(frame);
      if (leaving) return drawLeaving();
      if (!on) return;
      const size = port();
      const count = on.files.length;
      let rects = math.cellsOf(on.layout, count, size);
      const move = on.move;
      const p = move ? Math.min(1, (performance.now() - move.start) / duration()) : 1;
      if (move && move.kind === 'arrange') {
        const old = math.cellsOf(move.from, count, size);
        rects = rects.map((rect, i) => mixRect(old[i], rect, ease(p)));
      }
      const cell = { width: rects[0].width, height: rects[0].height };
      if (cell.width !== on.cell.width || cell.height !== on.cell.height) {
        on.view = math.resizeCompare(on.view, on.photos, on.cell, cell);
        on.cell = cell;
      }
      const sharp = math.comparePercent(on.view, on.photos) >= 300;
      on.items.forEach((it, i) => {
        let rect = rects[i];
        let at = math.placeOf(on.view, i);
        if (move && move.kind === 'enter' && i === on.main) {
          rect = mixRect(whole(), rect, ease(p));
          at = mixView(move.from, at, ease(p));
        }
        put(it, on.photos[i], rect, at, sharp);
        if (!move) it.sharpener.check(on.photos[i], at.scale);
      });
      if (move && p < 1) frame = requestAnimationFrame(draw);
      else if (move) settle();
      deps.onChange();
    }

    // The photo that was on screen has reached its cell; the others and the
    // names come in after it.
    function settle() {
      on.move = null;
      layer.classList.remove('moving');
      for (const it of on.items) it.box.classList.remove('main');
      arrange();
    }

    function arrange() {
      const size = port();
      const { coming } = on;
      // While the window is on its way to the size asked for, the shapes it
      // passes through say nothing about the arrangement.
      if (coming) {
        const there = Math.abs(coming.width - size.width) <= 2 && Math.abs(coming.height - size.height) <= 2;
        if (!there && !on.move && !coming.until) coming.until = performance.now() + 1200;
        if (there || (coming.until && performance.now() > coming.until)) on.coming = null;
        else return;
      }
      if (on.move) return;
      rearrange(math.pickLayout(on.photos, size, on.layout));
    }

    function rearrange(layout) {
      if (layout === on.layout) return;
      if (duration()) on.move = { kind: 'arrange', from: on.layout, start: performance.now() };
      on.layout = layout;
      draw();
    }

    function resize() {
      if (on) arrange();
      draw();
    }

    // Leaving full screen brings back a window that was never fitted to the
    // photos.
    async function refitWindow() {
      if (!on) return;
      const mine = on;
      const window_ = await window.turink.viewerCompare(sizesOf(on.photos), on.fresh);
      if (on !== mine || !window_) return;
      on.coming = window_;
      rearrange(window_.layout);
      draw();
    }

    // ------------------------------------------------ going back

    // to answers how the single photo will be shown in the window as it is
    // now; main is the photo that grows into it, or -1 when none does.
    function leave(main, to, done) {
      if (!on) return;
      layer.classList.remove('moving');
      for (const it of on.items) it.box.classList.remove('main');
      const was = on;
      on = null;
      const moves = main !== -1 && was.photos[main] && duration();
      leaving = { ...was, main, to, done, start: performance.now(), at: moves ? math.placeOf(was.view, main) : null };
      if (!moves) return finish();
      layer.classList.add('moving');
      was.items[main].box.classList.add('main');
      draw();
    }

    function drawLeaving() {
      const { main, items, photos, layout, files, at, to, start } = leaving;
      const p = Math.min(1, (performance.now() - start) / duration());
      const rects = math.cellsOf(layout, files.length, port());
      items.forEach((it, i) => {
        if (i === main) put(it, photos[i], mixRect(rects[i], whole(), ease(p)), mixView(at, to(), ease(p)), false);
      });
      if (p < 1) frame = requestAnimationFrame(draw);
      else finish();
    }

    function finish() {
      cancelAnimationFrame(frame);
      const was = leaving;
      leaving = null;
      layer.classList.remove('moving');
      on = null;
      layer.textContent = '';
      layer.hidden = true;
      if (was) was.done();
    }

    // Everything off the screen at once, for a photo opened from elsewhere.
    function clear() {
      cancel();
      on = null;
      finish();
    }

    // ------------------------------------------------ pointer and keys

    function cellAt(x, y) {
      const rects = math.cellsOf(on.layout, on.files.length, port());
      const i = rects.findIndex((r) => x >= r.x && x <= r.x + r.width && y >= r.y && y <= r.y + r.height);
      return i === -1 ? null : { index: i, point: { x: x - rects[i].x, y: y - rects[i].y } };
    }

    const middle = () => ({ x: on.cell.width / 2, y: on.cell.height / 2 });

    function change(view) {
      if (view === on.view) return;
      on.view = view;
      draw();
    }

    function zoom(factor, point = middle(), alone = -1) {
      const { photos, cell } = on;
      if (alone === -1) {
        change(math.zoomTogether(on.view, factor, point, photos, cell));
        deps.hud(deps.format(deps.strings().zoom, { percent: math.comparePercent(on.view, photos) }));
      } else if (photos[alone]) {
        change(math.zoomAlone(on.view, alone, factor, point, photos, cell));
        deps.hud(deps.format(deps.strings().aloneZoom, { percent: Math.round(math.placeOf(on.view, alone).scale * 100) }));
      }
    }

    function pan(dx, dy, alone = -1) {
      const { photos, cell } = on;
      change(alone === -1 ? math.panTogether(on.view, dx, dy, photos, cell) : math.panAlone(on.view, alone, dx, dy, photos, cell));
    }

    function setMode(mode) {
      change(math.compareMode(on.view, mode, on.photos, on.cell));
      deps.hud(mode === 'fit' ? deps.strings().fitDone : deps.strings().actualDone);
    }

    let gesture = { at: -Infinity, target: null };
    function onWheel(e, interpret) {
      const now = performance.now();
      if (now - gesture.at > GESTURE_GAP) {
        const under = cellAt(e.clientX, e.clientY);
        gesture = { at: now, target: under && { alone: e.altKey ? under.index : -1 } };
      }
      gesture.at = now;
      if (!gesture.target) return;
      const { alone } = gesture.target;
      const zoomed = alone !== -1 || math.movable(on.view, on.photos, on.cell);
      // There are no pages to turn here, so a mouse wheel always zooms.
      const intent = interpret(e, { zoomed, wheel: e.metaKey ? 'nav' : 'zoom' }, now);
      if (intent.type === 'zoom') {
        const under = cellAt(e.clientX, e.clientY);
        if (under) zoom(intent.factor, under.point, alone);
      } else if (intent.type === 'pan') pan(intent.dx, intent.dy, alone);
    }

    function onMouseDown(e) {
      const under = cellAt(e.clientX, e.clientY);
      if (!under) return null;
      const alone = e.altKey ? under.index : -1;
      const start = on.view;
      const { cell } = on;
      const mine = on;
      // Given how far the pointer has come since the button went down.
      return (dx, dy) => {
        // A window resized under the pointer has moved the photos already.
        if (on !== mine || on.cell !== cell) return;
        const { photos } = on;
        change(alone === -1 ? math.panTogether(start, dx, dy, photos, cell) : math.panAlone(start, alone, dx, dy, photos, cell));
      };
    }

    function onDoubleClick(e) {
      const under = cellAt(e.clientX, e.clientY);
      if (!under) return;
      if (e.altKey) {
        if (!on.photos[under.index]) return;
        change(math.resetAlone(on.view, under.index, on.photos, on.cell));
        deps.hud(deps.strings().aloneReset);
      } else if (on.view.mode !== 'fit') setMode('fit');
      else {
        const percent = math.comparePercent(on.view, on.photos);
        if (percent !== 100) change(math.zoomTogether(on.view, actualFactor(), under.point, on.photos, on.cell));
        deps.hud(deps.strings().actualDone);
      }
    }

    const actualFactor = () => math.compareMode(on.view, 'actual', on.photos, on.cell).scale / on.view.scale;

    function toggleNames() {
      on.names = !on.names;
      layer.classList.toggle('nameless', !on.names);
      deps.onChange();
      return on.names;
    }

    return {
      get active() {
        return Boolean(on);
      },
      get pending() {
        return Boolean(pending);
      },
      get leaving() {
        return Boolean(leaving);
      },
      get files() {
        return on ? on.files : [];
      },
      get fresh() {
        return Boolean(on && on.fresh);
      },
      get names() {
        return Boolean(on && on.names);
      },
      get mode() {
        return on ? on.view.mode : 'fit';
      },
      get percent() {
        return on ? math.comparePercent(on.view, on.photos) : 0;
      },
      get grabbable() {
        return Boolean(on) && math.movable(on.view, on.photos, on.cell);
      },
      photoOf: (file) => (on ? on.photos[on.files.indexOf(file)] || null : null),
      aligned: () => !on || math.sameShape(on.photos),
      fileAt: (x, y) => {
        const under = on && cellAt(x, y);
        return under ? on.files[under.index] : null;
      },
      begin,
      cancel,
      leave,
      finish,
      clear,
      resize,
      refitWindow,
      zoom,
      setMode,
      toggleNames,
      onWheel,
      onMouseDown,
      onDoubleClick,
    };
  }

  window.TurinkViewerCompare = { create };
})();
