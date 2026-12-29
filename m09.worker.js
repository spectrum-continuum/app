// Runs Spectrum M1 and M0.9 away from the page, so typing and scrolling stay smooth.
// Transformers.js does the math on the Mac's graphics chip (WebGPU). On this Mac the model files come from
// Hugging Face; on this Mac M0.9 comes from downloaded/m0.9/ instead, which serve.py fills from its release.
import { AutoModelForCausalLM, AutoTokenizer, InterruptableStoppingCriteria, TextStreamer, env }
  from 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@4.4.0';
import { chatPrompt } from './prompt.mjs';

const onThisMac = ['127.0.0.1', 'localhost'].includes(self.location.hostname);
env.localModelPath = new URL('.', self.location).pathname;

// Each website download is pinned to the version that was tested, so a later upload can't change what visitors run.
const MODELS = {
  m1: { name: 'M1', repo: 'continuum-spectrum/spectrum-m1', revision: 'c13b7cfbb02b219bdeaa6c3c3cbc2da55703a888' },
  'm0.9': { name: 'M0.9', repo: 'continuum-spectrum/spectrum-m0.9', revision: '70f359b65ed9a22ca9c7dcd3cba38850331ba0a5',
    folder: 'downloaded/m0.9' },
};
const MAX_QUESTION = 2000; // letters; keeps a very long paste from stalling the model
const WINDOW = 512; // tokens M1 was trained to see, question and reply together
const M1_REPLY = 400;
const M1_QUESTION = 312; // a long question may take more than the history does; its reply is then shorter
const stoppers = new Map();
const status = text => postMessage({ status: text });

let loaded; // only one model stays in memory
function load(id) {
  if (loaded?.id === id) return loaded.ready;
  const old = loaded;
  const { name, repo, revision, folder } = MODELS[id];
  const local = onThisMac && Boolean(folder);
  const current = loaded = { id };
  current.ready = (async () => {
    await old?.ready.then(([, model]) => model.dispose(), () => {});
    env.allowLocalModels = local; // off by default in a worker
    env.allowRemoteModels = !local;
    env.useBrowserCache = !local; // keep a download; this Mac's copy needs no second one
    const from = local ? folder : repo;
    const version = local ? {} : { revision };
    // Shows how much of the big file has arrived (or has been read back from the browser's cache).
    const progress_callback = ({ status: kind, file, progress }) => {
      if (!local && kind === 'progress' && file.endsWith('.onnx_data')) {
        status(progress < 100 ? `Getting ${name}: ${Math.floor(progress)}%` : `Starting ${name}`);
      }
    };
    const [tokenizer, model] = await Promise.all([
      AutoTokenizer.from_pretrained(from, version),
      AutoModelForCausalLM.from_pretrained(from,
        { ...version, dtype: 'q8', device: 'webgpu', use_external_data_format: true, progress_callback }),
    ]);
    // The model files do not say how long each remembered entry is, and the library would guess 0.
    for (const input of model.sessions.model.inputMetadata) {
      input.shape?.forEach((size, i) => { if (size === 'kv_cache_dim') input.shape[i] = model.config.head_dim; });
    }
    return [tokenizer, model];
  })();
  current.ready.catch(() => { if (loaded === current) loaded = null; }); // so the next message tries again
  return current.ready;
}

async function answer(id, which, messages, stop) {
  const [tokenizer, model] = await load(which);
  if (stop.interrupted) return;
  status('Thinking');
  // Each model gets the format it was trained on. M0.9 only reads the newest message.
  const m1 = which === 'm1';
  const size = text => tokenizer.encode(text).length;
  const prompt = m1
    ? chatPrompt(messages, text => size(text) <= WINDOW - M1_REPLY, text => size(text) <= M1_QUESTION)
    : `User: ${messages.at(-1).content.slice(-MAX_QUESTION)}\nSpectrum:`;
  const streamer = new TextStreamer(tokenizer, {
    skip_prompt: true,
    skip_special_tokens: true,
    callback_function: piece => postMessage({ id, piece }),
  });
  await model.generate({
    ...tokenizer(prompt),
    max_new_tokens: m1 ? Math.min(M1_REPLY, WINDOW - size(prompt)) : 40,
    ...(m1 && { eos_token_id: tokenizer.encode('<|endoftext|>')[0] }),
    do_sample: false,
    streamer,
    stopping_criteria: stop,
  });
}

let queue = Promise.resolve(); // one reply at a time
onmessage = ({ data: { id, model, messages, stop } }) => {
  if (stop) return stoppers.get(id)?.interrupt();
  const stopper = new InterruptableStoppingCriteria();
  stoppers.set(id, stopper);
  queue = queue
    .then(() => answer(id, model, messages, stopper))
    .then(() => postMessage({ id, done: true }), error => postMessage({ id, error: String(error.message ?? error) }))
    .finally(() => stoppers.delete(id));
};
