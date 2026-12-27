'use strict';

const test = require('node:test');
const assert = require('node:assert');

global.window = { devicePixelRatio: 2 };
const { lacking, sideOf } = require('../src/renderer/photo-source');

const copy = { width: 4000, height: 6000, pixels: 2880 };

test('a copy is enough for a photo fitted into the window', () => {
  assert.strictEqual(sideOf({ width: 1200, height: 800 }), 2400);
  assert.strictEqual(lacking(copy, 800 / 6000), 0);
});

test('zooming in beyond the copy asks for what is shown, never more than the photo has', () => {
  assert.strictEqual(lacking(copy, 0.3), 3600);
  assert.strictEqual(lacking(copy, 1), 6000);
  assert.strictEqual(lacking(copy, 8), 6000);
});

test('a difference too small to see is let be, and a whole photo lacks nothing', () => {
  assert.strictEqual(lacking(copy, 2900 / 12000), 0);
  assert.strictEqual(lacking({ ...copy, pixels: 6000 }, 8), 0);
});
