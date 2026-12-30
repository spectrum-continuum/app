// Connects the chat to Spectrum P0.1, which runs in this page (see engine.js).
// generate(messages, signal) yields pieces of the reply.
(() => {
  const { createModel, answer } = typeof module === 'undefined' ? self.engine : require('./engine.js');

  const PUBLISHED = 'https://raw.githubusercontent.com/spectrum-continuum/models/main/p0.1/';

  // A website carries its own copy (pack.py puts it there); this Mac gets the published one.
  const onThisMac = typeof location === 'undefined' || ['127.0.0.1', 'localhost'].includes(location.hostname);
  const FOLDER = onThisMac ? PUBLISHED : 'p0.1/';

  // The browser keeps the download and only asks whether it changed, so a newly published model is picked up.
  async function download(name) {
    const desktop = typeof window === 'undefined' ? null : window.desktop; // the app has its own installed copy
    if (desktop?.read) return new Response(await desktop.read(name));
    const response = await fetch(FOLDER + name, { cache: 'no-cache' });
    if (!response.ok) throw new Error(`Could not load ${name} (${response.status}).`);
    return response;
  }

  let loading;
  function load() {
    loading ??= Promise.all([
      download('weights.safetensors').then(r => r.arrayBuffer()),
      download('letters.json').then(r => r.json()),
    ]).then(([weights, letters]) => createModel(weights, letters));
    loading.catch(() => { loading = null; }); // so the next message tries again
    return loading;
  }

  // Lets the page draw and react. Unlike setTimeout, this is not slowed down in a background tab.
  function pause() {
    return new Promise(done => {
      const { port1, port2 } = new MessageChannel();
      port1.onmessage = () => { port1.close(); done(); };
      port2.postMessage(0);
    });
  }

  // P0.1 has no memory of earlier turns, so it only gets the newest message.
  async function* reply(model, text, signal) {
    let since = performance.now();
    for (const piece of answer(model, text)) {
      if (piece) yield piece;
      if (performance.now() - since > 12) {
        await pause();
        since = performance.now();
      }
      if (signal.aborted) return;
    }
  }

  const api = {
    load,
    forget() { loading = null; }, // after it was uninstalled or downloaded again
    reply,
    async *generate(messages, signal) {
      const model = await load();
      if (!signal.aborted) yield* reply(model, messages.at(-1).content, signal);
    },
  };
  if (typeof module !== 'undefined') module.exports = api;
  else window.model = api;
})();
