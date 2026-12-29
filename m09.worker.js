// Runs Spectrum M0.9 away from the page, so typing and scrolling stay smooth.
// Transformers.js does the math on the Mac's graphics chip (WebGPU). On this Mac the model files come from
// downloaded/m0.9/, which serve.py fills from the published release; a website gets them from Hugging Face.
import { AutoModelForCausalLM, AutoTokenizer, InterruptableStoppingCriteria, TextStreamer, env }
  from 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@4.4.0';

const onThisMac = ['127.0.0.1', 'localhost'].includes(self.location.hostname);
env.allowLocalModels = onThisMac; // off by default in a worker
env.allowRemoteModels = !onThisMac;
env.localModelPath = new URL('.', self.location).pathname;
env.useBrowserCache = !onThisMac; // keep a website download; this Mac's copy needs no second one

const MODEL = onThisMac ? 'downloaded/m0.9' : 'continuum-spectrum/spectrum-m0.9';
// The exact version that was tested, so a later upload can't change what visitors run.
const VERSION = onThisMac ? {} : { revision: '70f359b65ed9a22ca9c7dcd3cba38850331ba0a5' };
const MAX_QUESTION = 2000; // letters; keeps a very long paste from stalling the model
const stoppers = new Map();
const status = text => postMessage({ status: text });

// Shows how much of the big file has arrived (or has been read back from the browser's cache).
function progress_callback({ status: kind, file, progress }) {
  if (!onThisMac && kind === 'progress' && file.endsWith('.onnx_data')) {
    status(progress < 100 ? `Getting M0.9: ${Math.floor(progress)}%` : 'Starting M0.9');
  }
}

let loading;
function load() {
  loading ??= Promise.all([
    AutoTokenizer.from_pretrained(MODEL, VERSION),
    AutoModelForCausalLM.from_pretrained(MODEL,
      { ...VERSION, dtype: 'q8', device: 'webgpu', use_external_data_format: true, progress_callback }),
  ]).then(([tokenizer, model]) => {
    // The model files do not say how long each remembered entry is, and the library would guess 0.
    for (const input of model.sessions.model.inputMetadata) {
      input.shape?.forEach((size, i) => { if (size === 'kv_cache_dim') input.shape[i] = model.config.head_dim; });
    }
    return [tokenizer, model];
  });
  loading.catch(() => { loading = null; }); // so the next message tries again
  return loading;
}

async function answer(id, question, stop) {
  const [tokenizer, model] = await load();
  if (stop.interrupted) return;
  status('Thinking');
  const streamer = new TextStreamer(tokenizer, {
    skip_prompt: true,
    skip_special_tokens: true,
    callback_function: piece => postMessage({ id, piece }),
  });
  await model.generate({
    ...tokenizer(`User: ${question.slice(-MAX_QUESTION)}\nSpectrum:`), // the format M0.9 was trained on
    max_new_tokens: 40,
    do_sample: false,
    streamer,
    stopping_criteria: stop,
  });
}

let queue = Promise.resolve(); // one reply at a time
onmessage = ({ data: { id, question, stop } }) => {
  if (stop) return stoppers.get(id)?.interrupt();
  const stopper = new InterruptableStoppingCriteria();
  stoppers.set(id, stopper);
  queue = queue
    .then(() => answer(id, question, stopper))
    .then(() => postMessage({ id, done: true }), error => postMessage({ id, error: String(error.message ?? error) }))
    .finally(() => stoppers.delete(id));
};
