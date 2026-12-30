'use strict';

// How long to stay awake, chosen either as a length or as the time it ends.
// A length starts counting when the switch is turned on, so its end moves with
// the clock. An end time stays put, so the length left shrinks toward it.

(function (root) {
  const MINUTE = 60000;
  const STEP = 30;
  const MAX = 1440;
  const DEFAULT = 120;

  const forMinutes = (minutes) => ({ minutes, until: null });

  // The length last set on the slider, as it was stored. Anything the slider
  // could not have been set to counts as nothing stored.
  function remembered(stored) {
    const minutes = Number(stored);
    return Number.isInteger(minutes / STEP) && minutes >= STEP && minutes <= MAX ? minutes : DEFAULT;
  }

  // The number typed into one field, or null when no clock shows it.
  function fieldValue(text, max) {
    if (!/^\d{1,2}$/.test(text)) return null;
    const value = Number(text);
    return value <= max ? value : null;
  }

  // Whether another digit could still belong to the field: a 7 can only be
  // seven o'clock, while a 1 may be the start of 18.
  function fieldComplete(text, max) {
    return text.length === 2 || (text.length === 1 && Number(text) * 10 > max);
  }

  // The hour of the day a typed number means. 0 and 13 to 23 exist only on a
  // 24-hour clock and decide morning or afternoon themselves; 1 to 12 keep the
  // half of the day that is selected.
  function hourOfDay(text, afternoon) {
    const typed = fieldValue(text, 23);
    if (typed === null) return null;
    if (typed === 0 || typed > 12) return typed;
    return (typed % 12) + (afternoon ? 12 : 0);
  }

  // The next time the clock shows this hour and minute, today or tomorrow. The
  // time it shows now counts as tomorrow's. Null when either is missing.
  function untilClock(hour, minute, now) {
    if (hour === null || minute === null) return null;
    const at = new Date(now);
    at.setHours(hour, minute, 0, 0);
    if (at.getTime() <= now) at.setDate(at.getDate() + 1);
    return { minutes: null, until: at.getTime() };
  }

  // An end time that has gone by is dropped for the length the slider was last
  // set to. Rolling it over would quietly turn it into almost a full day.
  function settle(choice, now, minutes) {
    return choice.until !== null && choice.until <= now ? forMinutes(minutes) : choice;
  }

  // Rounded up so the result never ends before the time that was asked for. A
  // day that gains an hour from daylight saving still fits the tasks' limit.
  function minutesFrom(choice, now) {
    if (choice.until === null) return choice.minutes;
    return Math.min(MAX, Math.max(1, Math.ceil((choice.until - now) / MINUTE)));
  }

  function endOf(choice, now) {
    return choice.until === null ? now + choice.minutes * MINUTE : choice.until;
  }

  function clockParts(time) {
    const at = new Date(time);
    const hours = at.getHours();
    return { afternoon: hours >= 12, hour: String(hours % 12 || 12), minute: String(at.getMinutes()).padStart(2, '0') };
  }

  function isLaterDay(time, now) {
    return new Date(time).toDateString() !== new Date(now).toDateString();
  }

  const api = { STEP, MAX, DEFAULT, forMinutes, remembered, fieldValue, fieldComplete, hourOfDay, untilClock, settle, minutesFrom, endOf, clockParts, isLaterDay };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.TurinkStayAwakeTime = api;
})(this);
