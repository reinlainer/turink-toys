'use strict';

// Conveniences a screen keeps for this window alone, such as a slider's last
// position, as opposed to settings shared with the command line. Losing one is
// harmless, so storage that is unavailable or damaged reads as nothing kept.

(function () {
  function prefs(screen) {
    return {
      get(key, fallback = null) {
        try {
          const value = JSON.parse(localStorage.getItem(`${screen}.${key}`));
          return value === null ? fallback : value;
        } catch {
          return fallback;
        }
      },
      set(key, value) {
        try {
          localStorage.setItem(`${screen}.${key}`, JSON.stringify(value));
        } catch {
          // Nothing is kept, and the screen starts from its defaults next time.
        }
      },
    };
  }

  window.TurinkPrefs = prefs;
})();
