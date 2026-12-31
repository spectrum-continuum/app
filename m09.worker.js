// Runs Spectrum M1.1, M1 and M0.9 away from the page, so typing and scrolling stay smooth.
// Transformers.js does the math on the Mac's graphics chip (WebGPU). On this Mac the model files come from
// Hugging Face; on this Mac M0.9 comes from downloaded/m0.9/ instead, which serve.py fills from its release.
import { AutoModelForCausalLM, AutoTokenizer, InterruptableStoppingCriteria, TextStreamer, env }
  from 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@4.4.0';
import { chatPrompt, sampling } from './prompt.mjs';
import './catalog.js';

const onThisMac = ['127.0.0.1', 'localhost'].includes(self.location.hostname);
env.localModelPath = new URL('.', self.location).pathname;

const { MODELS } = self.catalog;
const MAX_QUESTION = 2000; // letters; keeps a very long paste from stalling the model
const WINDOW = 512; // tokens M1 was trained to see, question and reply together
const M1_REPLY = 400;
const M1_PROMPT = 312; // history and question; a long one leaves a shorter reply, never under 200
const stoppers = new Map();
const status = text => postMessage({ status: text });

let loading; // a worker only ever gets one model: m09.js starts a new worker to change
function load(id) {
  if (loading) return loading;
  const { name, repo, revision, folder } = MODELS[id];
  const local = onThisMac && Boolean(folder);
  loading = (async () => {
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
  loading.catch(() => { loading = null; }); // so the next message tries again
  return loading;
}

async function answer(id, which, messages, stop, again) {
  const [tokenizer, model] = await load(which);
  if (stop.interrupted) return;
  status('Thinking');
  // Each model gets the format it was trained on. M0.9 only reads the newest message.
  const m1 = which.startsWith('m1'); // M1.1 was trained on the same format as M1
  const size = text => tokenizer.encode(text).length;
  const prompt = m1
    ? chatPrompt(messages, text => size(text) <= M1_PROMPT)
    : `User: ${messages.at(-1).content.slice(-MAX_QUESTION)}\nSpectrum:`;
  const streamer = new TextStreamer(tokenizer, {
    skip_prompt: true,
    skip_special_tokens: true,
    callback_function: piece => postMessage({ id, piece }),
    token_callback_function: () => postMessage({ id, token: true }), // text arrives by the word, so count tokens apart
  });
  await model.generate({
    ...tokenizer(prompt),
    max_new_tokens: m1 ? Math.min(M1_REPLY, WINDOW - size(prompt)) : 40,
    ...(m1 && { eos_token_id: tokenizer.encode('<|endoftext|>')[0] }),
    ...sampling(messages, again),
    streamer,
    stopping_criteria: stop,
  });
}

let queue = Promise.resolve(); // one reply at a time
onmessage = ({ data: { id, model, messages, stop, download, again } }) => {
  if (download) { // Settings: fetch and keep the files, without chatting
    load(download).then(() => postMessage({ downloaded: true }), error => postMessage({ error: String(error.message ?? error) }));
    return;
  }
  if (stop) return stoppers.get(id)?.interrupt();
  const stopper = new InterruptableStoppingCriteria();
  stoppers.set(id, stopper);
  queue = queue
    .then(() => answer(id, model, messages, stopper, again))
    .then(() => postMessage({ id, done: true }), error => postMessage({ id, error: String(error.message ?? error) }))
    .finally(() => stoppers.delete(id));
};
