'use strict';

// Where a photo sits in the viewer, as plain numbers so the rules can be tested
// without a window. A view is { scale, cx, cy }: the photo's scale and how far
// its centre is from the centre of the window. The second half is the same for
// two to four photos compared side by side.

(function (root) {
  const MAX_SCALE = 16;

  // Fitting never enlarges a photo smaller than the window; it is shown at
  // its own size instead of blown up.
  function fitScale(photo, port) {
    return Math.min(port.width / photo.width, port.height / photo.height, 1);
  }

  function widthScale(photo, port) {
    return port.width / photo.width;
  }

  // A photo larger than the window can be moved until its edge meets the
  // window's edge; a smaller one stays centred.
  function clamp(view, photo, port) {
    const mx = Math.max(0, (photo.width * view.scale - port.width) / 2);
    const my = Math.max(0, (photo.height * view.scale - port.height) / 2);
    return {
      scale: view.scale,
      cx: Math.max(-mx, Math.min(mx, view.cx)),
      cy: Math.max(-my, Math.min(my, view.cy)),
    };
  }

  function modeView(mode, photo, port) {
    if (mode === 'width') {
      const scale = widthScale(photo, port);
      // Fitting the width starts at the top of the photo, where reading begins.
      return clamp({ scale, cx: 0, cy: (photo.height * scale - port.height) / 2 }, photo, port);
    }
    return { scale: mode === 'actual' ? 1 : fitScale(photo, port), cx: 0, cy: 0 };
  }

  // Zooms so the point under the pointer stays under it. The point is given
  // relative to the window's top left corner.
  function zoomAt(view, next, point, photo, port) {
    const scale = Math.max(fitScale(photo, port) * 0.5, Math.min(MAX_SCALE, next));
    const ox = point.x - port.width / 2;
    const oy = point.y - port.height / 2;
    return clamp(
      {
        scale,
        cx: ox - ((ox - view.cx) * scale) / view.scale,
        cy: oy - ((oy - view.cy) * scale) / view.scale,
      },
      photo,
      port
    );
  }

  function pan(view, dx, dy, photo, port) {
    return clamp({ scale: view.scale, cx: view.cx + dx, cy: view.cy + dy }, photo, port);
  }

  function larger(view, photo, port) {
    return photo.width * view.scale > port.width + 1 || photo.height * view.scale > port.height + 1;
  }

  // Which named mode a view is in, so the label can say "Fit" rather than a
  // bare percentage.
  function modeOf(view, photo, port) {
    if (Math.abs(view.scale - fitScale(photo, port)) < 1e-4) return 'fit';
    if (Math.abs(view.scale - 1) < 1e-4) return 'actual';
    if (Math.abs(view.scale - widthScale(photo, port)) < 1e-4) return 'width';
    return 'free';
  }

  // ------------------------------------------------ comparing: which photos

  const MAX_COMPARED = 4;

  // Two to four picked photos are compared as they are; otherwise the photo
  // being looked at is compared with its neighbour, so there is always
  // something to compare with. picks and list hold photos only, picks in the
  // order they were picked. In the viewer the photo on screen joins the picks;
  // from the grid the picks stand on their own.
  //
  // Returns { files, stand }, where stand is 'next' or 'previous' when there
  // were too many photos and that neighbour stood in for them, or
  // { files: null, reason } where reason is 'few' or 'many'.
  function compareTargets({ picks, list, current, from }) {
    let wanted = picks;
    if (current && !picks.includes(current) && (from === 'viewer' || picks.length === 1)) wanted = [...picks, current];
    if (wanted.length >= 2 && wanted.length <= MAX_COMPARED) return { files: wanted, stand: null };

    const at = list.indexOf(current || (picks.length === 1 ? picks[0] : null));
    const many = wanted.length > MAX_COMPARED;
    if (at === -1 || list.length < 2) return { files: null, reason: many ? 'many' : 'few' };
    const last = at === list.length - 1;
    return {
      files: last ? [list[at - 1], list[at]] : [list[at], list[at + 1]],
      stand: many ? (last ? 'previous' : 'next') : null,
    };
  }

  // ------------------------------------------------ comparing: arrangement

  // In the order preferred when they show the photos about equally large.
  const LAYOUTS = ['row', 'grid', 'column'];
  const GAP = 2;
  // Another arrangement is worth changing to only when it shows the photos at
  // least this much larger.
  const WORTH = 1.1;

  function shape(layout, count) {
    if (layout === 'column') return { columns: 1, rows: count };
    if (layout === 'grid') return { columns: 2, rows: Math.ceil(count / 2) };
    return { columns: count, rows: 1 };
  }

  function cellsOf(layout, count, port) {
    const { columns, rows } = shape(layout, count);
    const width = (port.width - GAP * (columns - 1)) / columns;
    const height = (port.height - GAP * (rows - 1)) / rows;
    return Array.from({ length: count }, (_, i) => ({
      x: (i % columns) * (width + GAP),
      y: Math.floor(i / columns) * (height + GAP),
      width,
      height,
    }));
  }

  // The photo with the most pixels sets the scale the others are matched to. A
  // photo that could not be read is null and takes no part.
  function leadOf(photos) {
    let lead = -1;
    photos.forEach((photo, i) => {
      if (photo && (lead === -1 || photo.width * photo.height > photos[lead].width * photos[lead].height)) lead = i;
    });
    return lead;
  }

  const fill = (photo, cell) => Math.min(cell.width / photo.width, cell.height / photo.height);

  // Every photo fills its cell the same way whatever its resolution, so an
  // export at half the size is as large as its original. base is each photo's
  // scale against the lead's; scale is the lead's own, never above its real
  // size.
  function matched(photos, cell) {
    const lead = leadOf(photos);
    if (lead === -1) return { base: photos.map(() => 1), scale: 1 };
    const own = fill(photos[lead], cell);
    return { base: photos.map((photo) => (photo ? fill(photo, cell) / own : 1)), scale: Math.min(1, own) };
  }

  // How large the smallest photo ends up in an arrangement.
  function smallest(layout, photos, port) {
    const { base, scale } = matched(photos, cellsOf(layout, photos.length, port)[0]);
    return Math.min(...photos.map((photo, i) => (photo ? Math.sqrt(photo.width * photo.height) * base[i] * scale : Infinity)));
  }

  function pickLayout(photos, port, current) {
    if (leadOf(photos) === -1) return current || 'row';
    const choices = LAYOUTS.filter((layout) => layout !== 'grid' || photos.length > 2);
    const sizes = new Map(choices.map((layout) => [layout, smallest(layout, photos, port)]));
    const best = Math.max(...sizes.values());
    if (current && best < sizes.get(current) * WORTH) return current;
    return choices.find((layout) => best < sizes.get(layout) * WORTH);
  }

  // The arrangement that suits a room of this size, and the window that holds
  // it with no more empty space than the photos' own shapes leave.
  function compareWindow(photos, room) {
    const layout = pickLayout(photos, room);
    const { columns, rows } = shape(layout, photos.length);
    const cell = cellsOf(layout, photos.length, room)[0];
    const { base, scale } = matched(photos, cell);
    const widest = Math.max(0, ...photos.map((photo, i) => (photo ? photo.width * base[i] * scale : 0))) || cell.width;
    const tallest = Math.max(0, ...photos.map((photo, i) => (photo ? photo.height * base[i] * scale : 0))) || cell.height;
    return {
      layout,
      width: Math.round(widest * columns + GAP * (columns - 1)),
      height: Math.round(tallest * rows + GAP * (rows - 1)),
    };
  }

  // Photos of one shape line up by themselves; a cropped one does not.
  function sameShape(photos) {
    const ratios = photos.filter(Boolean).map((photo) => photo.width / photo.height);
    return ratios.length === 0 || Math.max(...ratios) / Math.min(...ratios) < 1.01;
  }

  // ------------------------------------------------ comparing: moving together

  // A comparison is { base, own, scale, x, y, mode }. scale, x and y are shared
  // by every photo. own is what one photo was moved by on its own: how much
  // larger, and how far, counted at a shared scale of 1. Zooming and moving
  // together only ever change the shared part, which is why a photo lined up
  // by hand stays lined up.
  //
  // mode is 'fit', 'actual' or 'free' as for a single photo, or 'follow' for
  // photos moved apart while fitted: they keep growing and shrinking with the
  // window without being fitted anew.

  const untouched = (view) => view.own.every((o) => o.scale === 1 && o.x === 0 && o.y === 0);

  // Where one photo sits in its cell, as a single photo's view.
  function placeOf(view, i) {
    const own = view.own[i];
    return {
      scale: view.scale * view.base[i] * own.scale,
      cx: view.x + own.x * view.scale,
      cy: view.y + own.y * view.scale,
    };
  }

  // The shared part moves until every photo has met its edge. One that meets
  // it sooner goes along and shows what is beyond it.
  function clampTogether(view, photos, cell) {
    const axis = (at, own, side) => {
      let low = Infinity;
      let high = -Infinity;
      photos.forEach((photo, i) => {
        if (!photo) return;
        const room = Math.max(0, (photo[side] * placeOf(view, i).scale - cell[side]) / 2);
        const off = view.own[i][own] * view.scale;
        low = Math.min(low, -room - off);
        high = Math.max(high, room - off);
      });
      return low > high ? 0 : Math.max(low, Math.min(high, at));
    };
    return { ...view, x: axis(view.x, 'x', 'width'), y: axis(view.y, 'y', 'height') };
  }

  // The box around all the photos laid over one another, at a shared scale
  // of 1. A crop lined up with its original lies inside the original.
  function extent(view, photos) {
    const box = { left: Infinity, right: -Infinity, top: Infinity, bottom: -Infinity };
    photos.forEach((photo, i) => {
      if (!photo) return;
      const own = view.own[i];
      const w = (photo.width * view.base[i] * own.scale) / 2;
      const h = (photo.height * view.base[i] * own.scale) / 2;
      box.left = Math.min(box.left, own.x - w);
      box.right = Math.max(box.right, own.x + w);
      box.top = Math.min(box.top, own.y - h);
      box.bottom = Math.max(box.bottom, own.y + h);
    });
    return box;
  }

  // The shared scale at which the photo with the most pixels is at its real
  // size.
  function actualScale(view, photos) {
    const lead = leadOf(photos);
    return lead === -1 ? 1 : 1 / (view.base[lead] * view.own[lead].scale);
  }

  function fittedScale(view, photos, cell) {
    const box = extent(view, photos);
    if (!Number.isFinite(box.left)) return 1;
    return Math.min(cell.width / (box.right - box.left), cell.height / (box.bottom - box.top), actualScale(view, photos));
  }

  function compareMode(view, mode, photos, cell) {
    if (leadOf(photos) === -1) return { ...view, mode };
    const scale = mode === 'actual' ? actualScale(view, photos) : fittedScale(view, photos, cell);
    const box = extent(view, photos);
    const centred = { ...view, mode, scale, x: (-scale * (box.left + box.right)) / 2, y: (-scale * (box.top + box.bottom)) / 2 };
    return clampTogether(centred, photos, cell);
  }

  function startCompare(photos, cell) {
    const { base } = matched(photos, cell);
    const view = { base, own: photos.map(() => ({ scale: 1, x: 0, y: 0 })), scale: 1, x: 0, y: 0, mode: 'fit' };
    return compareMode(view, 'fit', photos, cell);
  }

  // The percentage shown, which is the scale of the photo with the most pixels.
  const comparePercent = (view, photos) => Math.round((view.scale / actualScale(view, photos)) * 100);

  // Zooms every photo by the same factor around the same point of its cell,
  // given from the cell's top left corner.
  function zoomTogether(view, factor, point, photos, cell) {
    const fit = fittedScale(view, photos, cell);
    const scale = Math.max(fit * 0.5, Math.min(MAX_SCALE * actualScale(view, photos), view.scale * factor));
    const f = scale / view.scale;
    const px = point.x - cell.width / 2;
    const py = point.y - cell.height / 2;
    const next = clampTogether({ ...view, scale, x: px - (px - view.x) * f, y: py - (py - view.y) * f }, photos, cell);
    const near = (a, b) => Math.abs(a / b - 1) < 1e-4;
    const mode = near(scale, fit) ? 'fit' : near(scale, actualScale(view, photos)) ? 'actual' : 'free';
    return mode === 'fit' ? compareMode(next, 'fit', photos, cell) : { ...next, mode };
  }

  function panTogether(view, dx, dy, photos, cell) {
    const next = clampTogether({ ...view, x: view.x + dx, y: view.y + dy }, photos, cell);
    if (next.x === view.x && next.y === view.y) return view;
    return { ...next, mode: view.mode === 'fit' || view.mode === 'follow' ? 'follow' : 'free' };
  }

  function movable(view, photos, cell) {
    const far = 1e7;
    const a = clampTogether({ ...view, x: -far, y: -far }, photos, cell);
    const b = clampTogether({ ...view, x: far, y: far }, photos, cell);
    return b.x - a.x > 1 || b.y - a.y > 1;
  }

  // ------------------------------------------------ comparing: one on its own

  const REACH = 48;

  function withOwn(view, i, own) {
    return { ...view, own: view.own.map((o, n) => (n === i ? own : o)), mode: view.mode === 'fit' ? 'follow' : view.mode };
  }

  // One photo goes anywhere as long as some of it stays in its cell to be
  // taken hold of again.
  function placeAlone(view, i, scale, cx, cy, photos, cell) {
    const reach = (side) => Math.max(0, (photos[i][side] * scale + cell[side]) / 2 - REACH);
    const x = Math.max(-reach('width'), Math.min(reach('width'), cx));
    const y = Math.max(-reach('height'), Math.min(reach('height'), cy));
    return withOwn(view, i, {
      scale: scale / (view.scale * view.base[i]),
      x: (x - view.x) / view.scale,
      y: (y - view.y) / view.scale,
    });
  }

  function panAlone(view, i, dx, dy, photos, cell) {
    if (!photos[i]) return view;
    const at = placeOf(view, i);
    return placeAlone(view, i, at.scale, at.cx + dx, at.cy + dy, photos, cell);
  }

  function zoomAlone(view, i, factor, point, photos, cell) {
    if (!photos[i]) return view;
    const at = placeOf(view, i);
    const fit = fill(photos[i], cell);
    const scale = Math.max(fit * 0.1, Math.min(MAX_SCALE * Math.max(1, fit), at.scale * factor));
    const f = scale / at.scale;
    const px = point.x - cell.width / 2;
    const py = point.y - cell.height / 2;
    return placeAlone(view, i, scale, px - (px - at.cx) * f, py - (py - at.cy) * f, photos, cell);
  }

  function resetAlone(view, i, photos, cell) {
    const next = { ...view, own: view.own.map((o, n) => (n === i ? { scale: 1, x: 0, y: 0 } : o)) };
    if (next.mode === 'follow' && untouched(next)) return compareMode(next, 'fit', photos, cell);
    return clampTogether(next, photos, cell);
  }

  // A new cell size. How the photos relate to one another is worked out again
  // only while none has been lined up by hand.
  function resizeCompare(view, photos, from, to) {
    const next = untouched(view) ? { ...view, base: matched(photos, to).base } : view;
    if (next.mode === 'fit') return compareMode(next, 'fit', photos, to);
    if (next.mode !== 'follow') return clampTogether(next, photos, to);
    const k = matched(photos, to).scale / matched(photos, from).scale;
    return clampTogether({ ...next, scale: next.scale * k, x: next.x * k, y: next.y * k }, photos, to);
  }

  // ------------------------------------------------ names

  // A name is cut in the middle, because an edited copy differs from its
  // original at the end. The tail that always stays is the extension and the
  // few characters before it. Letters are counted as they are read: macOS may
  // store a Korean syllable as two or three characters.
  const TAIL = 10;

  function splitName(name) {
    const text = name.normalize('NFC');
    const dot = text.lastIndexOf('.');
    const stem = dot > 0 ? text.slice(0, dot) : text;
    const letters = Array.from(new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(stem), (s) => s.segment);
    return [letters.slice(0, -TAIL).join(''), letters.slice(-TAIL).join('') + text.slice(stem.length)];
  }

  // Names to tell photos apart by. Those that share a name carry their folder,
  // and as many folders above it as it takes.
  function labelsOf(files) {
    const parts = files.map((file) => file.normalize('NFC').split('/').filter(Boolean));
    const label = (i, depth) => parts[i].slice(-depth).join('/');
    return files.map((file, i) => {
      let depth = 1;
      const clash = () => files.some((other, n) => other !== file && label(n, depth) === label(i, depth));
      while (depth < parts[i].length && clash()) depth += 1;
      return label(i, depth);
    });
  }

  const api = {
    fitScale, widthScale, clamp, modeView, zoomAt, pan, larger, modeOf, MAX_SCALE,
    MAX_COMPARED, compareTargets,
    cellsOf, pickLayout, compareWindow, sameShape,
    startCompare, placeOf, compareMode, comparePercent, zoomTogether, panTogether, movable,
    panAlone, zoomAlone, resetAlone, resizeCompare, untouched,
    splitName, labelsOf,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.TurinkViewerMath = api;
})(this);
