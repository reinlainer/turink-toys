'use strict';

// The one helper every renderer module needs. Building nodes rather than
// assigning innerHTML keeps task titles and file paths from being read as
// markup, which matters because both come from outside the window.

(function () {
  function el(tag, className, text) {
    const node = document.createElement(tag);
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

  window.TurinkDom = { el, statusLine };
})();
