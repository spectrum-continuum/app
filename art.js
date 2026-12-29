// Draws the Continuum logo as ASCII, from the same shapes as site/assets/logo.svg:
// a four-pointed star and a ring, with a beam of light through them that can lean.
(() => {
  const COLS = 81, ROWS = 21;
  const CELL_W = 0.602, CELL_H = 1.1; // one Hack letter, in em; .art in style.css uses the same line height
  const RADIUS = ROWS * CELL_H / 2;   // the star fills the height
  const UNIT = 117.5 / RADIUS;        // em to logo units
  const RAMP = ' .:-=+*#%@';          // emptier to fuller

  // One side of a star point, from its tip to the inner corner (a curve taken from the logo).
  const edge = Array.from({ length: 101 }, (_, i) => {
    const t = i / 100, s = 1 - t;
    return [3 * s * t * t * 3.377 + t ** 3 * 29.08, (s ** 3 + 3 * s * s * t) * 117.5 + 3 * s * t * t * 54.78 + t ** 3 * 29.08];
  });
  function inLogo(x, y) {
    const near = Math.min(Math.abs(x), Math.abs(y)), far = Math.max(Math.abs(x), Math.abs(y));
    const reach = edge.find(([across]) => across >= near)?.[1] ?? 0;
    return far <= reach || Math.abs(Math.hypot(x, y) - 62) <= 4;
  }

  const middle = (index, count, size) => (index - (count - 1) / 2) * size;
  const still = Array.from({ length: ROWS }, (_, row) => Array.from({ length: COLS }, (_, col) => {
    let hits = 0;
    for (let i = 0; i < 4; i++) for (let j = 0; j < 6; j++) {
      const x = middle(col, COLS, CELL_W) + middle(i, 4, CELL_W / 4);
      const y = middle(row, ROWS, CELL_H) + middle(j, 6, CELL_H / 6);
      if (inLogo(x * UNIT, y * UNIT)) hits++;
    }
    return RAMP[Math.ceil(hits / 24 * (RAMP.length - 1))];
  }));

  function logo(lean = 0) {
    const cos = Math.cos(lean * Math.PI / 180), sin = Math.sin(lean * Math.PI / 180);
    const half = COLS * CELL_W / 2;
    return still.map((line, row) => line.map((letter, col) => {
      if (letter !== ' ') return letter;
      const x = middle(col, COLS, CELL_W), y = middle(row, ROWS, CELL_H);
      const along = Math.abs(x * cos + y * sin) / half, off = Math.abs(y * cos - x * sin);
      if (Math.hypot(x, y) * UNIT < 66 || off > 2.6 - along * 2.1) return ' ';
      return along < 0.55 ? '=' : along < 0.75 ? '-' : along < 0.9 ? ':' : '.';
    }).join('')).join('\n');
  }

  // The same logo, small enough to sit beside a line of text.
  const mark = '  |  \n-(+)-\n  |  ';

  const api = { logo, mark };
  if (typeof module !== 'undefined') module.exports = api;
  else self.art = api;
})();
