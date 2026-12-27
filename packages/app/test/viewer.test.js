'use strict';

const test = require('node:test');
const assert = require('node:assert');

const math = require('../src/renderer/viewer-math');
const { createWheel } = require('../src/renderer/wheel-input');

const port = { width: 800, height: 600 };
const photo = { width: 4000, height: 3000 };

test('fitting shrinks a large photo but never enlarges a small one', () => {
  assert.strictEqual(math.fitScale(photo, port), 0.2);
  assert.strictEqual(math.fitScale({ width: 400, height: 300 }, port), 1);
});

test('fitting the width starts at the top of a tall photo', () => {
  const view = math.modeView('width', { width: 1000, height: 3000 }, port);
  assert.strictEqual(view.scale, 0.8);
  assert.strictEqual(view.cy, (3000 * 0.8 - 600) / 2);
});

test('zooming keeps the point under the pointer in place', () => {
  const start = math.modeView('fit', photo, port);
  const point = { x: 600, y: 150 };
  const before = {
    x: (point.x - port.width / 2 - start.cx) / start.scale,
    y: (point.y - port.height / 2 - start.cy) / start.scale,
  };
  const view = math.zoomAt(start, 1, point, photo, port);
  const after = {
    x: (point.x - port.width / 2 - view.cx) / view.scale,
    y: (point.y - port.height / 2 - view.cy) / view.scale,
  };
  assert.ok(Math.abs(before.x - after.x) < 1e-9);
  assert.ok(Math.abs(before.y - after.y) < 1e-9);
});

test('a photo cannot be dragged past its edges or off centre when it fits', () => {
  const zoomed = math.pan({ scale: 1, cx: 0, cy: 0 }, 99999, -99999, photo, port);
  assert.strictEqual(zoomed.cx, (4000 - 800) / 2);
  assert.strictEqual(zoomed.cy, -(3000 - 600) / 2);
  const fitted = math.pan(math.modeView('fit', photo, port), 50, 50, photo, port);
  assert.deepStrictEqual([fitted.cx, fitted.cy], [0, 0]);
});

test('zoom is bounded below by half the fit and above by the maximum', () => {
  const view = math.modeView('fit', photo, port);
  assert.strictEqual(math.zoomAt(view, 0.0001, { x: 400, y: 300 }, photo, port).scale, 0.1);
  assert.strictEqual(math.zoomAt(view, 999, { x: 400, y: 300 }, photo, port).scale, math.MAX_SCALE);
});

// Trackpad and mouse streams, as the mockup was checked with.
function feed(wheel, events, options, gap = 16, start = 1000) {
  let now = start;
  const out = [];
  for (const e of events) {
    out.push(wheel.interpret({ deltaMode: 0, deltaX: 0, deltaY: 0, ctrlKey: false, metaKey: false, ...e }, options, now));
    now += gap;
  }
  return out;
}

const fitted = { zoomed: false, wheel: 'nav' };

test('scrolling up and down on a trackpad leaves a fitted photo alone', () => {
  const out = feed(createWheel(), Array.from({ length: 10 }, () => ({ deltaY: 6.5 })), fitted);
  assert.ok(out.every((intent) => intent.type === 'none'));
  assert.strictEqual(out[0].kind, 'trackpad');
});

test('one swipe turns one page, momentum included', () => {
  const swipe = Array.from({ length: 25 }, (_, i) => ({ deltaX: 9 + (i < 10 ? 6 : -0.3 * i), deltaY: 0.4 }));
  const pages = feed(createWheel(), swipe, fitted).filter((intent) => intent.type === 'page');
  assert.deepStrictEqual(pages.map((p) => p.step), [1]);
});

test('a new swipe after a pause turns the next page', () => {
  const wheel = createWheel();
  const swipe = Array.from({ length: 8 }, () => ({ deltaX: -12 }));
  const first = feed(wheel, swipe, fitted).filter((intent) => intent.type === 'page');
  // The second swipe starts well after the first one's momentum has died.
  const later = feed(wheel, swipe, fitted, 16, 5000).filter((intent) => intent.type === 'page');
  assert.strictEqual(first.length, 1);
  assert.deepStrictEqual(later.map((p) => p.step), [-1]);
});

test('two fingers move a zoomed photo instead of turning pages', () => {
  const out = feed(createWheel(), [{ deltaX: 3.5, deltaY: 7.5 }], { zoomed: true, wheel: 'nav' });
  assert.deepStrictEqual(out[0], { type: 'pan', dx: -3.5, dy: -7.5, kind: 'trackpad' });
});

test('a pinch always zooms', () => {
  const out = feed(createWheel(), [{ deltaY: -12, ctrlKey: true }], fitted);
  assert.strictEqual(out[0].type, 'zoom');
  assert.ok(out[0].factor > 1);
});

test('a mouse wheel notch turns a page, and with ⌘ it zooms', () => {
  const wheel = createWheel();
  assert.deepStrictEqual(feed(wheel, [{ deltaY: 100 }], fitted)[0], { type: 'page', step: 1, kind: 'mouse' });
  assert.strictEqual(feed(wheel, [{ deltaY: -100, metaKey: true }], fitted, 16, 5000)[0].type, 'zoom');
});

test('the zoom option swaps the wheel and ⌘ + wheel', () => {
  const options = { zoomed: false, wheel: 'zoom' };
  assert.strictEqual(feed(createWheel(), [{ deltaY: 100 }], options)[0].type, 'zoom');
  assert.strictEqual(feed(createWheel(), [{ deltaY: 100, metaKey: true }], options)[0].type, 'page');
});

// ------------------------------------------------ comparing

const near = (a, b, within = 1e-6) => assert.ok(Math.abs(a - b) <= within, `${a} is not ${b}`);
const cellIn = (layout, count, room) => math.cellsOf(layout, count, room)[0];
const land = { width: 6000, height: 4000 };

// The room a comparison gets on a 1470 x 956 MacBook screen.
const room = { width: 1176, height: 735 };

test('two photos go side by side or one above the other, whichever shows them larger', () => {
  const pair = (width, height) => math.pickLayout([{ width, height }, { width, height }], room);
  assert.strictEqual(pair(4000, 6000), 'row');
  assert.strictEqual(pair(6000, 4000), 'row');
  assert.strictEqual(pair(4000, 3000), 'row');
  assert.strictEqual(pair(3840, 2160), 'column');
  assert.strictEqual(pair(5040, 2160), 'column');
});

test('three or four photos may also go two by two', () => {
  const many = (count, width, height, port) => math.pickLayout(Array.from({ length: count }, () => ({ width, height })), port);
  assert.strictEqual(many(4, 6000, 4000, room), 'grid');
  assert.strictEqual(many(3, 4000, 6000, room), 'row');
  assert.strictEqual(many(3, 6000, 4000, room), 'grid');
  assert.strictEqual(many(4, 9000, 1000, room), 'column');
});

test('arrangements that differ by less than a tenth keep the preferred order', () => {
  const square = { width: 1000, height: 1000 };
  assert.strictEqual(math.pickLayout([square, square], { width: 800, height: 830 }), 'row');
  assert.strictEqual(math.pickLayout([square, square], { width: 800, height: 900 }), 'column');
});

test('a shown arrangement stays until another is a tenth larger', () => {
  const square = { width: 1000, height: 1000 };
  assert.strictEqual(math.pickLayout([square, square], { width: 800, height: 830 }, 'column'), 'column');
  assert.strictEqual(math.pickLayout([square, square], { width: 830, height: 800 }, 'column'), 'column');
  assert.strictEqual(math.pickLayout([square, square], { width: 900, height: 800 }, 'column'), 'row');
});

test('the smallest photo decides the arrangement of photos of different shapes', () => {
  const wide = { width: 5000, height: 1000 };
  const tall = { width: 1000, height: 1500 };
  const photos = [wide, tall];
  const layout = math.pickLayout(photos, room);
  const size = (which) => {
    const cell = cellIn(which, 2, room);
    const view = math.startCompare(photos, cell);
    return Math.min(...photos.map((p, i) => Math.sqrt(p.width * p.height) * math.placeOf(view, i).scale));
  };
  const other = layout === 'row' ? 'column' : 'row';
  assert.ok(size(layout) * 1.1 > size(other));
});

test('the window for a comparison holds the photos without empty space', () => {
  const caps = [{ width: 3840, height: 2160 }, { width: 1920, height: 1080 }];
  const win = math.compareWindow(caps, room);
  assert.strictEqual(win.layout, 'column');
  assert.ok(win.width <= room.width && win.height <= room.height);
  const cell = cellIn('column', 2, win);
  near(cell.width / cell.height, 16 / 9, 0.01);
  assert.strictEqual(math.pickLayout(caps, win, 'column'), 'column');
  // Small photos are not blown up to fill the room.
  const small = math.compareWindow([{ width: 300, height: 200 }, { width: 300, height: 200 }], room);
  assert.deepStrictEqual(small, { layout: 'row', width: 602, height: 200 });
});

test('a photo that could not be read takes a cell but no part in the scale', () => {
  const win = math.compareWindow([null, land], room);
  assert.strictEqual(win.layout, 'row');
  const view = math.startCompare([null, land], cellIn('row', 2, win));
  assert.ok(math.placeOf(view, 1).scale > 0);
  assert.doesNotThrow(() => math.compareWindow([null, null], room));
  const none = math.startCompare([null, null], cellIn('row', 2, room));
  assert.ok(Number.isFinite(math.zoomTogether(none, 2, { x: 0, y: 0 }, [null, null], cellIn('row', 2, room)).scale));
});

const half = { width: 3000, height: 2000 };
const cell = { width: 600, height: 500 };

// Where a point of a photo, given as a share of its width and height from its
// centre, is seen in the cell.
function seen(view, photos, i, sx, sy) {
  const at = math.placeOf(view, i);
  return { x: at.cx + sx * photos[i].width * at.scale, y: at.cy + sy * photos[i].height * at.scale };
}

test('photos of different resolutions show the same part at the same size', () => {
  const photos = [half, land];
  let view = math.startCompare(photos, cell);
  assert.strictEqual(math.comparePercent(view, photos), 10);
  const same = () => {
    for (const [sx, sy] of [[-0.5, -0.5], [0.1, 0.3], [0.5, 0.5]]) {
      const a = seen(view, photos, 0, sx, sy);
      const b = seen(view, photos, 1, sx, sy);
      near(a.x, b.x);
      near(a.y, b.y);
    }
  };
  same();
  view = math.zoomTogether(view, 5, { x: 500, y: 100 }, photos, cell);
  same();
  view = math.panTogether(view, -9999, 80, photos, cell);
  same();
  view = math.compareMode(view, 'actual', photos, cell);
  same();
  near(math.placeOf(view, 1).scale, 1);
  near(math.placeOf(view, 0).scale, 2);
  assert.strictEqual(math.comparePercent(view, photos), 100);
});

test('a comparison of small photos never starts above their real size', () => {
  const photos = [{ width: 200, height: 100 }, { width: 100, height: 50 }];
  const view = math.startCompare(photos, cell);
  assert.strictEqual(math.placeOf(view, 0).scale, 1);
  assert.strictEqual(math.placeOf(view, 1).scale, 2);
});

test('zooming together keeps the point under the pointer in place', () => {
  const photos = [half, land];
  const start = math.startCompare(photos, cell);
  const point = { x: 420, y: 300 };
  const view = math.zoomTogether(start, 8, point, photos, cell);
  const share = (v, i) => {
    const at = math.placeOf(v, i);
    return (point.x - cell.width / 2 - at.cx) / (at.scale * photos[i].width);
  };
  near(share(start, 0), share(view, 0));
  near(share(start, 1), share(view, 1));
});

test('photos stop together once every one has met its edge', () => {
  // The wide one runs out of height long before the tall one does.
  const photos = [{ width: 4000, height: 2000 }, { width: 2000, height: 3000 }];
  let view = math.zoomTogether(math.startCompare(photos, cell), 4, { x: 300, y: 250 }, photos, cell);
  view = math.panTogether(view, 0, -99999, photos, cell);
  const edge = (i) => {
    const at = math.placeOf(view, i);
    return at.cy + (photos[i].height * at.scale) / 2 - cell.height / 2;
  };
  const edges = [edge(0), edge(1)].sort((a, b) => a - b);
  near(edges[1], 0);
  assert.ok(edges[0] < -1);
  assert.strictEqual(math.panTogether(view, 0, -10, photos, cell), view);
});

// A crop: the right-hand 3000 x 3000 of the 6000 x 4000 original, its centre
// 1500 right of and 500 below the original's.
const crop = { width: 3000, height: 3000 };
const cropped = [land, crop];

function linedUp(at = cell) {
  let view = math.startCompare(cropped, at);
  const want = math.placeOf(view, 0).scale;
  view = math.zoomAlone(view, 1, want / math.placeOf(view, 1).scale, { x: at.width / 2, y: at.height / 2 }, cropped, at);
  const now = math.placeOf(view, 1);
  return math.panAlone(view, 1, 1500 * want - now.cx, 500 * want - now.cy, cropped, at);
}

// Lined up means one pixel of the scene is the same size in both and in the
// same spot of its cell.
function assertLinedUp(view) {
  const a = math.placeOf(view, 0);
  const b = math.placeOf(view, 1);
  near(b.scale / a.scale, 1, 1e-9);
  near((b.cx - a.cx) / a.scale, 1500, 1e-4);
  near((b.cy - a.cy) / a.scale, 500, 1e-4);
}

test('moving one photo leaves the others where they are', () => {
  const start = math.startCompare(cropped, cell);
  const view = math.panAlone(math.zoomAlone(start, 1, 1.7, { x: 10, y: 20 }, cropped, cell), 1, 30, -40, cropped, cell);
  assert.deepStrictEqual(math.placeOf(view, 0), math.placeOf(start, 0));
  assert.notDeepStrictEqual(math.placeOf(view, 1), math.placeOf(start, 1));
});

test('a crop lined up by hand stays lined up through zooming, moving and edges', () => {
  let view = linedUp();
  assertLinedUp(view);
  view = math.zoomTogether(view, 6, { x: 480, y: 330 }, cropped, cell);
  assertLinedUp(view);
  view = math.panTogether(view, -140, 60, cropped, cell);
  assertLinedUp(view);
  for (const [dx, dy] of [[99999, 0], [0, 99999], [-99999, 0], [0, -99999]]) {
    view = math.panTogether(view, dx, dy, cropped, cell);
    assertLinedUp(view);
  }
  view = math.zoomTogether(view, 0.01, { x: 5, y: 5 }, cropped, cell);
  assertLinedUp(view);
  for (const mode of ['fit', 'actual', 'fit']) {
    view = math.compareMode(view, mode, cropped, cell);
    assertLinedUp(view);
  }
});

test('a crop lined up by hand stays lined up in another window or arrangement', () => {
  const sizes = [{ width: 900, height: 300 }, { width: 250, height: 700 }, { width: 600, height: 500 }];
  for (const prepare of [
    (view) => view,
    (view) => math.compareMode(view, 'fit', cropped, cell),
    (view) => math.compareMode(view, 'actual', cropped, cell),
    (view) => math.zoomTogether(view, 3, { x: 200, y: 200 }, cropped, cell),
  ]) {
    let view = prepare(linedUp());
    let from = cell;
    for (const to of sizes) {
      view = math.resizeCompare(view, cropped, from, to);
      from = to;
      assertLinedUp(view);
    }
  }
});

test('a crop lined up while fitted keeps its place as the window grows', () => {
  const view = linedUp();
  const bigger = math.resizeCompare(view, cropped, cell, { width: 1200, height: 1000 });
  near(math.placeOf(bigger, 0).scale, math.placeOf(view, 0).scale * 2);
  // Fitting a crop inside its original fits the original.
  near(math.placeOf(math.compareMode(view, 'fit', cropped, cell), 0).scale, 0.1);
});

test('putting one photo back undoes only what it was moved by', () => {
  const start = math.startCompare(cropped, cell);
  const back = math.resetAlone(linedUp(), 1, cropped, cell);
  assert.deepStrictEqual(back, start);
  const zoomed = math.zoomTogether(linedUp(), 4, { x: 300, y: 250 }, cropped, cell);
  const reset = math.resetAlone(zoomed, 1, cropped, cell);
  assert.ok(math.untouched(reset));
  near(math.placeOf(reset, 1).scale / math.placeOf(reset, 0).scale, math.placeOf(start, 1).scale / math.placeOf(start, 0).scale);
});

test('a photo moved on its own never leaves its cell entirely', () => {
  const view = math.panAlone(math.startCompare(cropped, cell), 1, 99999, 0, cropped, cell);
  const at = math.placeOf(view, 1);
  assert.ok(at.cx - (crop.width * at.scale) / 2 < cell.width / 2);
});

test('untouched photos are fitted again to a new window', () => {
  const photos = [land, { width: 2000, height: 3000 }];
  const to = { width: 300, height: 900 };
  const view = math.resizeCompare(math.startCompare(photos, cell), photos, cell, to);
  assert.deepStrictEqual(view, math.startCompare(photos, to));
});

test('only crops call for lining up by hand', () => {
  assert.ok(math.sameShape([land, half]));
  assert.ok(math.sameShape([land, { width: 1999, height: 1333 }]));
  assert.ok(!math.sameShape(cropped));
});

// ------------------------------------------------ which photos to compare

const list = ['a', 'b', 'c', 'd', 'e', 'f'];
const targets = (from, picks, current) => math.compareTargets({ from, picks, current, list });

test('with nothing picked the photo is compared with the next one', () => {
  for (const from of ['grid', 'viewer']) {
    assert.deepStrictEqual(targets(from, [], 'b'), { files: ['b', 'c'], stand: null });
    assert.deepStrictEqual(targets(from, [], 'f'), { files: ['e', 'f'], stand: null });
  }
});

test('one pick is compared with the photo being looked at', () => {
  for (const from of ['grid', 'viewer']) {
    assert.deepStrictEqual(targets(from, ['e'], 'b').files, ['e', 'b']);
    assert.deepStrictEqual(targets(from, ['b'], 'b').files, ['b', 'c']);
    assert.deepStrictEqual(targets(from, ['f'], 'f').files, ['e', 'f']);
    assert.deepStrictEqual(targets(from, ['/else/x'], 'b').files, ['/else/x', 'b']);
  }
});

test('two to four picks are compared in the order they were picked', () => {
  assert.deepStrictEqual(targets('grid', ['e', 'b'], 'a').files, ['e', 'b']);
  assert.deepStrictEqual(targets('grid', ['e', 'b', 'c', 'd'], 'a').files, ['e', 'b', 'c', 'd']);
  assert.deepStrictEqual(targets('viewer', ['e', 'b'], 'b').files, ['e', 'b']);
  assert.deepStrictEqual(targets('viewer', ['e', 'b'], 'a').files, ['e', 'b', 'a']);
  assert.deepStrictEqual(targets('viewer', ['e', 'b', 'c'], 'a').files, ['e', 'b', 'c', 'a']);
});

test('too many picks give way to the neighbouring photo, and it says so', () => {
  assert.deepStrictEqual(targets('viewer', ['b', 'c', 'd', 'e'], 'a'), { files: ['a', 'b'], stand: 'next' });
  assert.deepStrictEqual(targets('grid', ['a', 'b', 'c', 'd', 'e'], 'c'), { files: ['c', 'd'], stand: 'next' });
  assert.deepStrictEqual(targets('viewer', ['a', 'b', 'c', 'd', 'e'], 'f'), { files: ['e', 'f'], stand: 'previous' });
});

test('without two photos there is nothing to compare', () => {
  assert.deepStrictEqual(math.compareTargets({ from: 'viewer', picks: [], current: 'a', list: ['a'] }), { files: null, reason: 'few' });
  assert.deepStrictEqual(targets('grid', [], null), { files: null, reason: 'few' });
  assert.deepStrictEqual(targets('grid', ['a', 'b', 'c', 'd', 'e'], null), { files: null, reason: 'many' });
  assert.deepStrictEqual(targets('grid', ['e'], null).files, ['e', 'f']);
});

// ------------------------------------------------ names

test('a long name keeps its end, where an edited copy differs', () => {
  const [a, b] = ['2026_가족여행_제주도_협재해수욕장_원본.jpg', '2026_가족여행_제주도_협재해수욕장_수정2.jpg'].map(math.splitName);
  assert.strictEqual(a[0] + a[1], '2026_가족여행_제주도_협재해수욕장_원본.jpg');
  assert.ok(a[1].endsWith('_원본.jpg') && b[1].endsWith('_수정2.jpg'));
  assert.deepStrictEqual(math.splitName('short.png'), ['', 'short.png']);
  assert.deepStrictEqual(math.splitName('.hidden'), ['', '.hidden']);
});

test('a name stored as separate Korean letters is not cut inside a syllable', () => {
  const name = '아주긴이름의사진파일_수정본.jpg';
  assert.deepStrictEqual(math.splitName(name.normalize('NFD')), math.splitName(name));
});

test('photos of the same name are told apart by their folders', () => {
  assert.deepStrictEqual(math.labelsOf(['/p/a.jpg', '/p/b.jpg']), ['a.jpg', 'b.jpg']);
  assert.deepStrictEqual(math.labelsOf(['/p/원본/a.jpg', '/p/수정/a.jpg', '/p/b.jpg']), ['원본/a.jpg', '수정/a.jpg', 'b.jpg']);
  assert.deepStrictEqual(math.labelsOf(['/x/out/a.jpg', '/y/out/a.jpg']), ['x/out/a.jpg', 'y/out/a.jpg']);
});
