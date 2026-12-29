// Runs Spectrum P0.1 in plain JavaScript. The design mirrors models/spectrum-p0.1/spectrum.py:
// a letter-by-letter GPT that normalizes before each step.
(() => {
  const HEADS = 6;
  const MAX_QUESTION = 200; // leaves room for the reply in the 256 letters the model can see
  const MAX_REPLY = 100;

  // safetensors: header length (8 bytes), JSON header, then the raw numbers.
  function readWeights(buffer) {
    const size = Number(new DataView(buffer).getBigUint64(0, true));
    const header = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 8, size)));
    delete header.__metadata__;
    return (name, ...shape) => {
      const entry = header[name];
      if (entry?.dtype !== 'F32' || String(entry.shape) !== String(shape)) {
        throw new Error(`The model file does not match this version of Spectrum (${name}).`);
      }
      const [start, end] = entry.data_offsets;
      return new Float32Array(buffer.slice(8 + size + start, 8 + size + end));
    };
  }

  function createModel(buffer, letters) {
    const get = readWeights(buffer);
    const W = 330, CONTEXT = 256, LAYERS = 6, VOCAB = letters.length;
    const HEAD = W / HEADS;
    const tok = get('tok.weight', VOCAB, W);
    const pos = get('pos.weight', CONTEXT, W);
    const norm = name => [get(`${name}.weight`, W), get(`${name}.bias`, W)];
    const layers = Array.from({ length: LAYERS }, (_, i) => {
      const at = `blocks.layers.${i}`;
      return {
        ln1: norm(`${at}.ln1`), ln2: norm(`${at}.ln2`),
        query: get(`${at}.attention.query_proj.weight`, W, W),
        key: get(`${at}.attention.key_proj.weight`, W, W),
        value: get(`${at}.attention.value_proj.weight`, W, W),
        project: get(`${at}.attention.out_proj.weight`, W, W),
        up: get(`${at}.linear1.weight`, 4 * W, W), upBias: get(`${at}.linear1.bias`, 4 * W),
        down: get(`${at}.linear2.weight`, W, 4 * W), downBias: get(`${at}.linear2.bias`, W),
        // Keys and values of the letters so far, so each new letter is only worked out once.
        keys: new Float32Array(CONTEXT * W), values: new Float32Array(CONTEXT * W),
      };
    });
    const last = norm('blocks.ln');
    const out = get('out.weight', VOCAB, W), outBias = get('out.bias', VOCAB);

    const x = new Float32Array(W), h = new Float32Array(W), q = new Float32Array(W);
    const mixed = new Float32Array(W), result = new Float32Array(W);
    const wide = new Float32Array(4 * W), logits = new Float32Array(VOCAB);
    const scores = new Float32Array(CONTEXT);
    let length = 0;

    // to = matrix * from + bias
    function multiply(matrix, from, to, bias, offset = 0) {
      const n = from.length, rows = matrix.length / n;
      for (let r = 0, m = 0; r < rows; r++) {
        let sum = bias ? bias[r] : 0;
        for (let c = 0; c < n; c++) sum += matrix[m++] * from[c];
        to[offset + r] = sum;
      }
    }

    function normalize([scale, shift], from, to) {
      let mean = 0, variance = 0;
      for (let i = 0; i < W; i++) mean += from[i];
      mean /= W;
      for (let i = 0; i < W; i++) variance += (from[i] - mean) ** 2;
      const k = 1 / Math.sqrt(variance / W + 1e-5);
      for (let i = 0; i < W; i++) to[i] = (from[i] - mean) * k * scale[i] + shift[i];
    }

    function attend({ query, key, value, project, keys, values }) {
      const row = length * W;
      multiply(query, h, q);
      multiply(key, h, keys, null, row);
      multiply(value, h, values, null, row);
      mixed.fill(0);
      for (let start = 0; start < W; start += HEAD) {
        let top = -Infinity, total = 0;
        for (let t = 0; t <= length; t++) {
          let score = 0;
          for (let i = start; i < start + HEAD; i++) score += q[i] * keys[t * W + i];
          scores[t] = score / Math.sqrt(HEAD);
          if (scores[t] > top) top = scores[t];
        }
        for (let t = 0; t <= length; t++) total += scores[t] = Math.exp(scores[t] - top);
        for (let t = 0; t <= length; t++) {
          const share = scores[t] / total;
          for (let i = start; i < start + HEAD; i++) mixed[i] += share * values[t * W + i];
        }
      }
      multiply(project, mixed, result);
    }

    return {
      letters,
      get full() { return length === CONTEXT; },
      reset() { length = 0; },
      // Reads one letter and returns a score for every letter that could come next.
      step(id) {
        for (let i = 0; i < W; i++) x[i] = tok[id * W + i] + pos[length * W + i];
        for (const layer of layers) {
          normalize(layer.ln1, x, h);
          attend(layer);
          for (let i = 0; i < W; i++) x[i] += result[i];
          normalize(layer.ln2, x, h);
          multiply(layer.up, h, wide, layer.upBias);
          for (let i = 0; i < wide.length; i++) if (wide[i] < 0) wide[i] = 0;
          multiply(layer.down, wide, result, layer.downBias);
          for (let i = 0; i < W; i++) x[i] += result[i];
        }
        length++;
        normalize(last, x, h);
        multiply(out, h, logits, outBias);
        return logits;
      },
    };
  }

  // P0.1 only knows the letters it was trained on. Swap look-alikes, drop the rest.
  function clean(text, letters) {
    const known = new Set(letters);
    return [...text.normalize('NFKD').replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, '-').replace(/\s+/g, ' ')]
      .filter(letter => known.has(letter)).join('').trim().slice(-MAX_QUESTION);
  }

  // Yields the reply letter by letter, and '' after each letter it reads, so the caller can pause or stop.
  function* answer(model, text) {
    const { letters } = model;
    const question = clean(text, letters);
    if (!question) throw new Error('P0.1 can only read English letters, numbers and basic punctuation.');
    model.reset();
    let scores;
    for (const letter of `Q: ${question}\nA:`) {
      scores = model.step(letters.indexOf(letter));
      yield '';
    }
    for (let i = 0; i < MAX_REPLY; i++) {
      const next = scores.indexOf(Math.max(...scores)); // always the likeliest letter
      if (letters[next] === '\n') return;
      yield letters[next];
      if (model.full) return;
      scores = model.step(next);
    }
  }

  const api = { createModel, clean, answer };
  if (typeof module !== 'undefined') module.exports = api;
  else self.engine = api;
})();
