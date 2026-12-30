'use strict';

const test = require('node:test');
const assert = require('node:assert');

const time = require('../src/renderer/stay-awake-time');

const at = (day, hour, minute, second = 0) => new Date(2026, 11, day, hour, minute, second).getTime();

test('a length ends that long after now, so its end moves with the clock', () => {
  const choice = time.forMinutes(90);
  assert.strictEqual(time.endOf(choice, at(30, 14, 0)), at(30, 15, 30));
  assert.strictEqual(time.endOf(choice, at(30, 14, 10)), at(30, 15, 40));
  assert.strictEqual(time.minutesFrom(choice, at(30, 14, 10)), 90);
});

test('an end time stays put and the length left shrinks', () => {
  const choice = time.untilClock(18, 0, at(30, 14, 0));
  assert.strictEqual(time.minutesFrom(choice, at(30, 14, 0)), 240);
  assert.strictEqual(time.minutesFrom(choice, at(30, 17, 15)), 45);
  assert.strictEqual(time.endOf(choice, at(30, 17, 15)), at(30, 18, 0));
});

test('a time already past today, or showing now, means tomorrow', () => {
  const now = at(30, 14, 0, 30);
  assert.strictEqual(time.untilClock(9, 0, now).until, at(31, 9, 0));
  assert.strictEqual(time.untilClock(14, 0, now).until, at(31, 14, 0));
  assert.strictEqual(time.minutesFrom(time.untilClock(14, 0, now), now), time.MAX);
});

test('the length never ends before the time asked for', () => {
  const now = at(30, 14, 0, 40);
  const choice = time.untilClock(14, 1, now);
  assert.strictEqual(time.minutesFrom(choice, now), 1);
  assert.strictEqual(time.minutesFrom(time.untilClock(16, 0, now), now), 120);
});

test('an end time that has gone by falls back to the length last set', () => {
  const choice = time.untilClock(18, 0, at(30, 14, 0));
  assert.strictEqual(time.settle(choice, at(30, 17, 59, 59), 300), choice);
  assert.deepStrictEqual(time.settle(choice, at(30, 18, 0), 300), time.forMinutes(300));
});

test('only a length the slider can show is remembered', () => {
  assert.strictEqual(time.remembered('510'), 510);
  assert.strictEqual(time.remembered('30'), 30);
  assert.strictEqual(time.remembered('1440'), 1440);
  for (const bad of [null, '', '0', '45', '1470', '-30', 'x']) assert.strictEqual(time.remembered(bad), time.DEFAULT, String(bad));
});

test('a number no clock shows is not taken', () => {
  assert.strictEqual(time.fieldValue('60', 59), null);
  assert.strictEqual(time.fieldValue('', 59), null);
  assert.strictEqual(time.hourOfDay('24', false), null);
  assert.strictEqual(time.untilClock(null, 30, at(30, 14, 0)), null);
  assert.strictEqual(time.untilClock(18, null, at(30, 14, 0)), null);
});

test('an hour only a 24-hour clock has decides the half of the day itself', () => {
  for (const afternoon of [false, true]) {
    assert.strictEqual(time.hourOfDay('18', afternoon), 18);
    assert.strictEqual(time.hourOfDay('13', afternoon), 13);
    assert.strictEqual(time.hourOfDay('00', afternoon), 0);
  }
});

test('an hour both clocks have keeps the selected half of the day', () => {
  assert.strictEqual(time.hourOfDay('6', false), 6);
  assert.strictEqual(time.hourOfDay('6', true), 18);
  assert.strictEqual(time.hourOfDay('12', false), 0);
  assert.strictEqual(time.hourOfDay('12', true), 12);
});

test('every hour shown reads back as the same hour', () => {
  for (let hour = 0; hour < 24; hour += 1) {
    const shown = time.clockParts(at(30, hour, 5));
    assert.strictEqual(time.hourOfDay(shown.hour, shown.afternoon), hour);
    assert.strictEqual(shown.minute, '05');
  }
});

test('a field is complete once no further digit can belong to it', () => {
  assert.ok(!time.fieldComplete('', 23));
  assert.ok(!time.fieldComplete('1', 23));
  assert.ok(!time.fieldComplete('2', 23));
  assert.ok(time.fieldComplete('7', 23));
  assert.ok(time.fieldComplete('07', 23));
  assert.ok(!time.fieldComplete('5', 59));
  assert.ok(time.fieldComplete('6', 59));
});

test('an end on the next day is told apart from one today', () => {
  assert.ok(!time.isLaterDay(at(30, 23, 59), at(30, 14, 0)));
  assert.ok(time.isLaterDay(at(31, 0, 0), at(30, 14, 0)));
});

test('every length offered is one the tasks accept', () => {
  const { registry } = require('@turink/core');
  for (const id of ['power.keep-awake', 'power.lid']) {
    const { minimum, maximum, default: initial } = registry.get(id).input.properties.minutes;
    assert.ok(minimum <= 1, id);
    assert.strictEqual(maximum, time.MAX, id);
    assert.strictEqual(initial, time.DEFAULT, id);
  }
});
