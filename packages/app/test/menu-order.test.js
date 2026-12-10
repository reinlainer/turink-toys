'use strict';

const test = require('node:test');
const assert = require('node:assert');

const order = require('../src/renderer/menu-order');

const IDS = ['power', 'clipboard', 'images', 'apps', 'folders', 'disk', 'archive', 'mcp', 'other'];

test('with nothing saved the sidebar keeps its built-in order', () => {
  assert.deepStrictEqual(order.orderScreens(null, IDS), IDS);
  assert.deepStrictEqual(order.orderScreens(undefined, IDS), IDS);
  assert.ok(order.isDefaultOrder(null, IDS));
});

test('a saved order is followed', () => {
  const saved = ['archive', 'power', 'clipboard', 'images', 'apps', 'folders', 'disk', 'mcp', 'other'];
  assert.deepStrictEqual(order.orderScreens(saved, IDS), saved);
  assert.ok(!order.isDefaultOrder(saved, IDS));
});

test('a screen missing from the saved order is added at the end', () => {
  const saved = ['mcp', 'power', 'clipboard', 'images', 'apps', 'folders', 'disk', 'archive'];
  assert.deepStrictEqual(order.orderScreens(saved, [...IDS, 'notes']), [...saved, 'other', 'notes']);
});

test('saved screens that no longer exist, repeats and junk are dropped', () => {
  assert.deepStrictEqual(order.orderScreens(['gone', 'disk', 'disk', 42, 'power'], ['power', 'disk', 'mcp']), ['disk', 'power', 'mcp']);
  assert.deepStrictEqual(order.orderScreens('power', ['power', 'disk']), ['power', 'disk']);
});

test('the menu bar candidates are every screen but Folders, then the two submenus', () => {
  assert.deepStrictEqual(order.trayCandidates(['power', 'folders', 'disk']), ['screen:power', 'screen:disk', 'folders', 'tunnel']);
});

test('with nothing saved the menu bar holds what it always held', () => {
  const candidates = order.trayCandidates(IDS);
  assert.deepStrictEqual(order.trayEntries(null, candidates), ['screen:clipboard', 'screen:power', 'folders', 'tunnel']);
  assert.ok(order.isDefaultTray(null, candidates));
});

test('the menu bar keeps only known entries and never adds new ones', () => {
  const candidates = order.trayCandidates([...IDS, 'notes']);
  assert.deepStrictEqual(order.trayEntries(['tunnel', 'screen:gone', 'screen:disk', 'tunnel', 'screen:folders'], candidates), ['tunnel', 'screen:disk']);
  assert.deepStrictEqual(order.trayEntries([], candidates), []);
  assert.ok(!order.isDefaultTray([], candidates));
  assert.ok(order.isDefaultTray(['screen:clipboard', 'screen:power', 'folders', 'tunnel'], candidates));
});

test('moving an item, and the index a drop lands on', () => {
  assert.deepStrictEqual(order.move(['a', 'b', 'c', 'd'], 0, 2), ['b', 'c', 'a', 'd']);
  assert.deepStrictEqual(order.move(['a', 'b', 'c'], 2, 0), ['c', 'a', 'b']);
  assert.deepStrictEqual(order.move(['a', 'b', 'c'], 1, 9), ['a', 'c', 'b']);
  assert.deepStrictEqual(order.move(['a', 'b'], 5, 0), ['a', 'b']);
  // Dropping a after c: c sits at 2, and taking a out first shifts it to 1.
  assert.strictEqual(order.dropIndex(0, 2, true), 2);
  assert.strictEqual(order.dropIndex(0, 2, false), 1);
  assert.strictEqual(order.dropIndex(3, 1, false), 1);
  assert.strictEqual(order.dropIndex(3, 1, true), 2);
});
