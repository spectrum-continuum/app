// Connects the chat to Spectrum M1 and M0.9 (see m09.worker.js). Same generate(messages, signal) as model.js.
(() => {
  let worker;
  let has; // the model the worker is getting or holding
  let asked = 0;

  // Stops the worker if it is busy with a different model. That also stops that model's download;
  // otherwise the new model would wait behind it.
  function use(model) {
    if (worker && has !== model) forget(has);
  }

  function forget(model) {
    if (worker && has === model) {
      worker.terminate();
      worker = null;
      getting = null;
      changed();
    }
  }

  // Downloads, for Settings. `getting` is one the chat itself started.
  const downloads = new Map();
  let getting = null;
  let changed = () => {};
  const broken = 'Its code did not load. It needs the internet the first time.';

  function download(model) {
    if (downloads.has(model)) return downloads.get(model).done;
    const entry = { status: 'Starting', heard: new Set() };
    downloads.set(model, entry);
    entry.done = new Promise((resolve, reject) => {
      const own = new Worker('m09.worker.js', { type: 'module' });
      const finish = error => {
        own.terminate();
        downloads.delete(model);
        if (error) reject(error);
        else resolve();
        changed();
      };
      entry.cancel = () => finish(new Error('The download was cancelled.'));
      own.onmessage = ({ data }) => {
        if (data.downloaded) return finish();
        if (data.error) return finish(new Error(data.error));
        entry.status = data.status;
        entry.heard.forEach(hear => hear(data.status));
        changed();
      };
      own.onerror = () => finish(new Error(broken));
      own.postMessage({ download: model });
    });
    changed();
    return entry.done;
  }

  async function* generate(model, messages, signal, onStatus = () => {}, onToken = () => {}, again = false) {
    const fetching = downloads.get(model);
    if (fetching) { // don't download the same files twice
      fetching.heard.add(onStatus);
      onStatus(fetching.status);
      await Promise.race([fetching.done, new Promise(done => signal.addEventListener('abort', done, { once: true }))]);
      if (signal.aborted) return;
    }
    use(model);
    has = model;
    worker ??= new Worker('m09.worker.js', { type: 'module' });
    const id = ++asked;
    const queue = [];
    let wake;
    const push = data => { queue.push(data); wake?.(); };
    const listen = ({ data }) => { if (data.id === id || data.status) push(data); };
    const broke = () => { worker = null; push({ error: broken }); };
    const stop = () => { worker?.postMessage({ id, stop: true }); push({ done: true }); };
    const used = worker;
    used.addEventListener('message', listen);
    used.addEventListener('error', broke);
    signal.addEventListener('abort', stop);
    used.postMessage({ id, model, again, messages: messages.map(({ role, content }) => ({ role, content })) });
    try {
      while (!signal.aborted) {
        if (!queue.length) await new Promise(done => { wake = done; });
        const { piece, token, done, error, status } = queue.shift();
        if (status) {
          getting = status.startsWith('Getting') ? { model, status } : null;
          changed();
          onStatus(status);
          continue;
        }
        if (error) throw new Error(error);
        if (done) return;
        if (token) onToken();
        else yield piece;
      }
    } finally {
      used.removeEventListener('message', listen);
      used.removeEventListener('error', broke);
      signal.removeEventListener('abort', stop);
      if (getting?.model === model) getting = null;
      changed();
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

  window.bigModel = {
    use,
    forget,
    download,
    cancel: model => downloads.get(model)?.cancel(),
    // What is on its way, if anything: { text, cancellable }.
    state(model) {
      const own = downloads.get(model);
      if (own) return { text: own.status, cancellable: true };
      return getting?.model === model ? { text: getting.status, cancellable: false } : null;
    },
    watch(listener) { changed = listener; },
  };
  window.m11 = { generate: (...args) => generate('m1.1', ...args) };
  window.m1 = { generate: (...args) => generate('m1', ...args) };
  window.m09 = { generate: (...args) => generate('m0.9', ...args), available };
})();
