// Theme settings. Loaded in <head> so the page never flashes the wrong colors.
(() => {
  const KEY = 'spectrum.theme';
  // Each theme and its accents, as named in style.css. The first accent is the default.
  const THEMES = {
    mocha: ['mauve', 'rosewater', 'flamingo', 'pink', 'red', 'maroon', 'peach', 'yellow', 'green', 'teal', 'sky', 'sapphire', 'blue', 'lavender'],
    gruvbox: ['orange', 'red', 'yellow', 'green', 'aqua', 'blue', 'purple'],
    black: [],
    white: [],
  };
  const SIZES = [12, 20];
  const DEFAULTS = { theme: 'mocha', accent: 'mauve', size: 15 };

  // Saved settings may be old or hand-edited: anything invalid falls back to a default.
  function clean(raw) {
    const theme = Object.hasOwn(THEMES, raw?.theme) ? raw.theme : DEFAULTS.theme;
    const accents = THEMES[theme];
    const accent = accents.includes(raw?.accent) ? raw.accent : accents[0] ?? 'text';
    const size = parseFloat(raw?.size);
    return { theme, accent, size: size >= SIZES[0] && size <= SIZES[1] ? size : DEFAULTS.size };
  }

  if (typeof module !== 'undefined') {
    module.exports = { clean, DEFAULTS };
    return;
  }

  const root = document.documentElement;
  let settings;
  let picked = {}; // the accent last chosen in each theme

  function apply() {
    root.dataset.theme = settings.theme;
    root.style.setProperty('--accent', `var(--${settings.accent})`);
    root.style.setProperty('--size', `${settings.size / 16}rem`);
  }

  try {
    const saved = JSON.parse(localStorage.getItem(KEY));
    settings = clean(saved);
    picked = { ...saved?.accents, [settings.theme]: settings.accent };
  } catch {
    settings = clean();
  }
  apply();

  window.theme = {
    THEMES,
    get settings() { return settings; },
    set(changes) {
      if (changes.theme) changes = { accent: picked[changes.theme] ?? settings.accent, ...changes };
      settings = clean({ ...settings, ...changes });
      picked[settings.theme] = settings.accent;
      apply();
      try { localStorage.setItem(KEY, JSON.stringify({ ...settings, accents: picked })); } catch { /* still applies until the page closes */ }
    },
    reset() { picked = {}; this.set(DEFAULTS); },
  };
})();
