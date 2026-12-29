// Connects the chat to Spectrum M1 and M0.9 (see m09.worker.js). Same generate(messages, signal) as model.js.
(() => {
  let worker;
  let has; // the model the worker is getting or holding
  let asked = 0;

  // Stops the worker if it is busy with a different model. That also stops that model's download;
  // otherwise the new model would wait behind it.
  function use(model) {
    if (worker && has !== model) {
      worker.terminate();
      worker = null;
    }
  }

  async function* generate(model, messages, signal, onStatus = () => {}) {
    use(model);
    has = model;
    worker ??= new Worker('m09.worker.js', { type: 'module' });
    const id = ++asked;
    const queue = [];
    let wake;
    const push = data => { queue.push(data); wake?.(); };
    const listen = ({ data }) => { if (data.id === id || data.status) push(data); };
    const broke = () => { worker = null; push({ error: 'Its code did not load. It needs the internet the first time.' }); };
    const stop = () => { worker?.postMessage({ id, stop: true }); push({ done: true }); };
    const used = worker;
    used.addEventListener('message', listen);
    used.addEventListener('error', broke);
    signal.addEventListener('abort', stop);
    used.postMessage({ id, model, messages: messages.map(({ role, content }) => ({ role, content })) });
    try {
      while (!signal.aborted) {
        if (!queue.length) await new Promise(done => { wake = done; });
        const { piece, done, error, status } = queue.shift();
        if (status) { onStatus(status); continue; }
        if (error) throw new Error(error);
        if (done) return;
        yield piece;
      }
    } finally {
      used.removeEventListener('message', listen);
      used.removeEventListener('error', broke);
      signal.removeEventListener('abort', stop);
    }
  }

  // Can M0.9 be used here? A website gets it from Hugging Face; this Mac needs its downloaded copy.
  async function available() {
    if (!['127.0.0.1', 'localhost'].includes(location.hostname)) return true;
    try {
      const response = await fetch('downloaded/m0.9/config.json', { cache: 'no-cache' });
      return response.ok && (await response.json()).model_type === 'qwen3';
    } catch {
      return false;
    }
  }

  window.bigModel = { use };
  window.m1 = { generate: (...args) => generate('m1', ...args) };
  window.m09 = { generate: (...args) => generate('m0.9', ...args), available };
})();
