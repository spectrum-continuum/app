// Theme settings. Loaded in <head> so the page never flashes the wrong colors.
(() => {
  const KEY = 'spectrum.theme';
  const MODES = ['system', 'light', 'dark'];
  const SIZES = [12, 20];
  const DEFAULTS = { mode: 'dark', size: 15 };

  // Saved settings may be old or hand-edited: anything invalid falls back to a default.
  function clean(raw) {
    const mode = MODES.includes(raw?.mode) ? raw.mode : DEFAULTS.mode;
    const size = parseFloat(raw?.size);
    return { mode, size: size >= SIZES[0] && size <= SIZES[1] ? size : DEFAULTS.size };
  }

  if (typeof module !== 'undefined') {
    module.exports = { clean, DEFAULTS };
    return;
  }

  const root = document.documentElement;
  let settings;

  function apply() {
    root.dataset.theme = settings.mode; // "system" leaves the choice to the device, in style.css
    root.style.setProperty('--size', `${settings.size / 16}rem`);
  }

  try {
    settings = clean(JSON.parse(localStorage.getItem(KEY)));
  } catch {
    settings = clean();
  }
  apply();

  window.theme = {
    get settings() { return settings; },
    set(changes) {
      settings = clean({ ...settings, ...changes });
      apply();
      try { localStorage.setItem(KEY, JSON.stringify(settings)); } catch { /* still applies until the page closes */ }
    },
    reset() { this.set(DEFAULTS); },
  };
})();
