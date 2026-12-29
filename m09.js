// Connects the chat to Spectrum M0.9 (see m09.worker.js). Same generate(messages, signal) as model.js.
(() => {
  let worker;
  let asked = 0;

  async function* generate(messages, signal, onStatus = () => {}) {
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
    used.postMessage({ id, question: messages.at(-1).content }); // M0.9 only reads the newest message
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

  // Can it be used here? A website gets it from Hugging Face; this Mac needs its downloaded copy.
  async function available() {
    if (!['127.0.0.1', 'localhost'].includes(location.hostname)) return true;
    try {
      const response = await fetch('downloaded/m0.9/config.json', { cache: 'no-cache' });
      return response.ok && (await response.json()).model_type === 'qwen3';
    } catch {
      return false;
    }
  }

  window.m09 = { generate, available };
})();
