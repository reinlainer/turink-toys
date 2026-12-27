'use strict';

// Line icons drawn on a 20-unit grid with the current text colour, so they
// follow the theme and the selected state without a second set. The markup is
// fixed here and never built from outside input.

(function () {
  const PATHS = {
    archive:
      '<rect x="3" y="4" width="14" height="4" rx="1"/><path d="M4.5 8v7.5a1 1 0 0 0 1 1h9a1 1 0 0 0 1-1V8"/><path d="M8.5 11h3"/>',
    disk:
      '<ellipse cx="10" cy="5.5" rx="6.5" ry="2.5"/><path d="M3.5 5.5v9c0 1.4 2.9 2.5 6.5 2.5s6.5-1.1 6.5-2.5v-9"/><path d="M3.5 10c0 1.4 2.9 2.5 6.5 2.5s6.5-1.1 6.5-2.5"/>',
    apps:
      '<rect x="3" y="3" width="5.5" height="5.5" rx="1.4"/><rect x="11.5" y="3" width="5.5" height="5.5" rx="1.4"/><rect x="3" y="11.5" width="5.5" height="5.5" rx="1.4"/><rect x="11.5" y="11.5" width="5.5" height="5.5" rx="1.4"/>',
    power:
      '<path d="M15.5 12.2A6.5 6.5 0 0 1 7.8 4.5a6.5 6.5 0 1 0 7.7 7.7z"/>',
    windows: '<rect x="2.5" y="6.5" width="11" height="10" rx="1.5"/><path d="M2.5 9.5h11"/><path d="M6.5 6.5V5A1.5 1.5 0 0 1 8 3.5h8A1.5 1.5 0 0 1 17.5 5v6.5A1.5 1.5 0 0 1 16 13h-2.5"/>',
    mcp: '<path d="M7.5 2.5v4M12.5 2.5v4"/><path d="M5 6.5h10v2.5a5 5 0 0 1-10 0z"/><path d="M10 14v3.5"/>',
    other: '<circle cx="5" cy="10" r="1.2"/><circle cx="10" cy="10" r="1.2"/><circle cx="15" cy="10" r="1.2"/>',
    activity: '<path d="M2.5 10h3l2-5 3.5 10 2-5h4.5"/>',
    sidebar: '<rect x="2.5" y="3.5" width="15" height="13" rx="2"/><path d="M7.5 3.5v13"/>',
    close: '<path d="M5.5 5.5l9 9M14.5 5.5l-9 9"/>',
    drop: '<path d="M10 3.5v9"/><path d="M6.5 9l3.5 3.5L13.5 9"/><path d="M3.5 13.5v1.5a1.5 1.5 0 0 0 1.5 1.5h10a1.5 1.5 0 0 0 1.5-1.5v-1.5"/>',
    file: '<path d="M5.5 2.5h6l3.5 3.5v10.5a1 1 0 0 1-1 1h-8.5a1 1 0 0 1-1-1v-13a1 1 0 0 1 1-1z"/><path d="M11.5 2.5V6H15"/>',
    folder: '<path d="M2.5 6V15a1 1 0 0 0 1 1h13a1 1 0 0 0 1-1V7.5a1 1 0 0 0-1-1H10L8.5 4.5h-5a1 1 0 0 0-1 1z"/>',
    zip: '<path d="M5.5 2.5h9a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1h-9a1 1 0 0 1-1-1v-13a1 1 0 0 1 1-1z"/><path d="M10 2.5v2M10 6v2M10 9.5v2"/><rect x="8.5" y="12.5" width="3" height="2.5" rx=".5"/>',
    check: '<path d="M4.5 10.5l3.5 3.5 7.5-8"/>',
    alert: '<path d="M10 3l7.5 13.5h-15z"/><path d="M10 8.5v3.5M10 14.2v.3"/>',
    refresh: '<path d="M16 10a6 6 0 1 1-1.76-4.24"/><path d="M16 3.5v3.5h-3.5"/>',
    undo: '<path d="M7.5 5L4 8.5 7.5 12"/><path d="M4 8.5h7.5a4.5 4.5 0 0 1 0 9H9"/>',
    search: '<circle cx="8.5" cy="8.5" r="5"/><path d="M12.5 12.5l4 4"/>',
    terminal: '<rect x="2.5" y="3.5" width="15" height="13" rx="2"/><path d="M6 8l2.5 2L6 12M10.5 12.5H14"/>',
    chevron: '<path d="M7.5 5l5 5-5 5"/>',
    sort: '<path d="M6.5 3.5v13M6.5 16.5L4 14M6.5 16.5L9 14M13.5 16.5v-13M13.5 3.5L11 6M13.5 3.5L16 6"/>',
    gear: '<circle cx="10" cy="10" r="2.6"/><path d="M10 2.5v2M10 15.5v2M2.5 10h2M15.5 10h2M4.7 4.7l1.4 1.4M13.9 13.9l1.4 1.4M4.7 15.3l1.4-1.4M13.9 6.1l1.4-1.4"/><circle cx="10" cy="10" r="5.5"/>',
    filter: '<path d="M3.5 4.5h13l-5 6v5l-3 1.5v-6.5z"/>',
    play: '<path d="M6.5 4v12l9.5-6z"/>',
    move: '<path d="M2.5 6V15a1 1 0 0 0 1 1h13a1 1 0 0 0 1-1V7.5a1 1 0 0 0-1-1H10L8.5 4.5h-5a1 1 0 0 0-1 1z"/><path d="M8 11.5h5M11 9.5l2 2-2 2"/>',
    lid: '<rect x="4" y="4" width="12" height="8" rx="1"/><path d="M2 15h16"/>',
    moon: '<path d="M15.5 12.2A6.5 6.5 0 0 1 7.8 4.5a6.5 6.5 0 1 0 7.7 7.7z"/>',
    grip: '<circle cx="7.5" cy="5.5" r="1"/><circle cx="12.5" cy="5.5" r="1"/><circle cx="7.5" cy="10" r="1"/><circle cx="12.5" cy="10" r="1"/><circle cx="7.5" cy="14.5" r="1"/><circle cx="12.5" cy="14.5" r="1"/>',
    pencil: '<path d="M12.5 4.5l3 3-8.5 8.5H4v-3z"/><path d="M11 6l3 3"/>',
    copy: '<rect x="7" y="7" width="9.5" height="9.5" rx="1.5"/><path d="M13 7V5a1.5 1.5 0 0 0-1.5-1.5h-6A1.5 1.5 0 0 0 4 5v6a1.5 1.5 0 0 0 1.5 1.5H7"/>',
    external: '<path d="M11.5 3.5h5v5"/><path d="M16.5 3.5L9.5 10.5"/><path d="M15 11.5v4a1 1 0 0 1-1 1H4.5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1h4"/>',
    plus: '<path d="M10 4.5v11M4.5 10h11"/>',
    'arrow-up-right': '<path d="M6.5 13.5l7-7M8 6.5h5.5V12"/>',
    clipboard: '<rect x="4.5" y="4" width="11" height="13.5" rx="1.5"/><path d="M7.5 4V3.2a.7.7 0 0 1 .7-.7h3.6a.7.7 0 0 1 .7.7V4"/><path d="M7 14.5l2.2-2.5 1.6 1.6 1.2-1.1 1.5 2"/><circle cx="8.4" cy="8.6" r="1"/>',
    image: '<rect x="3" y="4" width="14" height="12" rx="2"/><circle cx="7.5" cy="8.5" r="1.5"/><path d="M3.5 14l4-4 3 3 2-2 4 4"/>',
    pick: '<circle cx="10" cy="10" r="7"/><path d="M6.8 10.2l2.2 2.2 4.2-4.6"/>',
    'chevron-down': '<path d="M5.5 8l4.5 4.5L14.5 8"/>',
    sliders: '<path d="M4 6h7M14.5 6H16M4 14h1.5M9 14h7"/><circle cx="12.75" cy="6" r="1.75"/><circle cx="7.25" cy="14" r="1.75"/>',
    lock: '<rect x="5" y="9" width="10" height="7.5" rx="1.5"/><path d="M7 9V6.5a3 3 0 0 1 6 0V9"/>',
    compare: '<rect x="2.5" y="4.5" width="6.5" height="11" rx="1.2"/><rect x="11" y="4.5" width="6.5" height="11" rx="1.2"/>',
    tag: '<path d="M3.5 4.5v4.8a1 1 0 0 0 .3.7l6.4 6.4a1 1 0 0 0 1.4 0l4.8-4.8a1 1 0 0 0 0-1.4L10 3.8a1 1 0 0 0-.7-.3H4.5a1 1 0 0 0-1 1z"/><circle cx="7" cy="7" r="1"/>',
    expand: '<path d="M4 8V4h4M16 8V4h-4M4 12v4h4M16 12v4h-4"/>',
    finder: '<rect x="3" y="3" width="14" height="14" rx="3"/><path d="M10 3c-1.2 2.6-1.6 4.8-1.2 7.5H10.5c-.2 2.2 0 4.3.6 6.5"/><path d="M6.5 7.2v1M13.5 7.2v1M6.5 12.6c2.1 1.3 4.9 1.3 7 0"/>',
    share: '<path d="M10 2.5v9.5M7 5.5l3-3 3 3"/><path d="M7 8.5H5.5a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h9a1 1 0 0 0 1-1v-6a1 1 0 0 0-1-1H13"/>',
    display: '<rect x="2.5" y="3.5" width="15" height="10" rx="1.5"/><path d="M7.5 17h5M10 13.5V17"/>',
  };

  function svg(name, size) {
    const body = PATHS[name] || '';
    const px = size || 18;
    return (
      `<svg viewBox="0 0 20 20" width="${px}" height="${px}" fill="none" stroke="currentColor" ` +
      `stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`
    );
  }

  function icon(name, className, size) {
    const span = document.createElement('span');
    span.className = 'icon' + (className ? ` ${className}` : '');
    span.innerHTML = svg(name, size);
    return span;
  }

  // Static markup in the page marks an icon slot with data-icon.
  function hydrate(root) {
    for (const node of (root || document).querySelectorAll('[data-icon]')) {
      node.innerHTML = svg(node.dataset.icon, Number(node.dataset.size) || undefined);
    }
  }

  window.TurinkIcons = { icon, svg, hydrate };
})();
