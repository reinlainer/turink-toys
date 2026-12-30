'use strict';

// The pieces every renderer module builds from. Building nodes rather than
// assigning innerHTML keeps task titles and file paths from being read as
// markup, which matters because both come from outside the window.

(function () {
  function el(tag, className, text) {
    const node = document.createElement(tag);
    // Nothing in the window submits a form, which is what a button does unless
    // told otherwise.
    if (tag === 'button') node.type = 'button';
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  // A dot, a bold state and an optional muted note, as cards show what a
  // setting is doing. `kind` is on, wait or warn.
  function statusLine(kind, title, rest) {
    const line = el('div', `status-line ${kind}`);
    line.append(el('span', 'status-dot'), el('strong', null, title));
    if (rest) line.appendChild(el('span', 'muted', rest));
    return line;
  }

  // A list of short points. They are one string with a line per point, because
  // a translation only ever replaces strings and may need a different number.
  function points(lines, className = 'setting-points') {
    const list = el('ul', className);
    for (const line of lines.split('\n').filter(Boolean)) list.appendChild(el('li', null, line));
    return list;
  }

  // An on/off switch. `onChange` gets the state asked for; a caller that reads
  // the state back afterwards draws what it read rather than the click.
  function switchInput(label, checked, onChange) {
    const input = el('input', 'switch');
    input.type = 'checkbox';
    input.setAttribute('role', 'switch');
    if (label) input.setAttribute('aria-label', label);
    input.checked = checked;
    input.addEventListener('change', () => onChange(input.checked, input));
    return input;
  }

  // The head of a card that turns something on: its name, what it does, and
  // the switch. `warning` is a line under the points.
  function settingHead({ title, lines, warning, control }) {
    const head = el('div', 'setting-head');
    const text = el('div', 'setting-text');
    text.appendChild(el('h2', null, title));
    if (lines) text.appendChild(points(lines));
    if (warning) text.appendChild(el('p', 'warning', warning));
    head.append(text, control);
    return head;
  }

  // The mark that something is on, with what it is doing.
  function activeMark(words) {
    const mark = el('span', 'status-on');
    mark.append(el('span', 'status-dot'), el('span', null, words));
    return mark;
  }

  window.TurinkDom = { el, statusLine, points, switchInput, settingHead, activeMark };
})();
