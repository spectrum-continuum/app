// Reads the Markdown a reply can hold. blocks splits it at its ``` lines: [text, code, text, code, ...]. A box still being written counts as code.
(() => {
  const blocks = content => content.split(/^[ \t]*```.*(?:\n|$)/m)
    .map((part, i) => (i % 2 ? part.replace(/\n$/, '') : part.replace(/^\n+|\n+$/g, '')));

  const cells = line => line.trim().replace(/^\||\|$/g, '').split(/(?<!\\)\|/).map(cell => cell.trim().replaceAll('\\|', '|'));
  const isRule = line => line.includes('|') && cells(line).every(cell => /^:?-+:?$/.test(cell));

  // Splits text at Markdown tables: each piece is a string, or a list of rows with the headings first.
  function tables(text) {
    const lines = text.split('\n');
    const out = [];
    let plain = [];
    const flush = () => {
      const part = plain.join('\n').replace(/^\n+|\n+$/g, '');
      if (part) out.push(part);
      plain = [];
    };
    for (let i = 0; i < lines.length; i++) {
      if (!(lines[i].includes('|') && isRule(lines[i + 1] ?? '') && cells(lines[i]).length === cells(lines[i + 1]).length)) {
        plain.push(lines[i]);
        continue;
      }
      flush();
      const head = cells(lines[i]);
      const rows = [head];
      for (i += 2; lines[i]?.includes('|'); i++) rows.push(head.map((_, n) => cells(lines[i])[n] ?? ''));
      i--;
      out.push(rows);
    }
    flush();
    return out;
  }

  if (typeof module !== 'undefined') module.exports = { blocks, tables };
  else window.code = { blocks, tables };
})();
