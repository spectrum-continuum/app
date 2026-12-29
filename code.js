// Splits a reply at its ``` lines: [text, code, text, code, ...]. A box still being written counts as code.
(() => {
  const blocks = content => content.split(/^[ \t]*```.*(?:\n|$)/m)
    .map((part, i) => (i % 2 ? part.replace(/\n$/, '') : part.replace(/^\n+|\n+$/g, '')));
  if (typeof module !== 'undefined') module.exports = { blocks };
  else window.code = { blocks };
})();
