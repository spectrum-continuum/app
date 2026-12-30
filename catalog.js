// The models the browser downloads and keeps. Used by the page and by m09.worker.js.
// Each is pinned to the version that was tested, so a later upload can't change what visitors run.
(() => {
  const MODELS = {
    'm1.1': { name: 'M1.1', size: '820 MB', repo: 'continuum-spectrum/spectrum-m1.1', revision: '226d53ee544e877a933ec5d6df6e1de85fa4098b' },
    m1: { name: 'M1', size: '820 MB', repo: 'continuum-spectrum/spectrum-m1', revision: 'c13b7cfbb02b219bdeaa6c3c3cbc2da55703a888' },
    'm0.9': { name: 'M0.9', size: '820 MB', repo: 'continuum-spectrum/spectrum-m0.9', revision: '70f359b65ed9a22ca9c7dcd3cba38850331ba0a5',
      folder: 'downloaded/m0.9' },
  };
  const CACHE = 'transformers-cache'; // where Transformers.js keeps downloads

  // `urls` is what the cache holds. The big weights file is saved only once it has arrived whole.
  const held = (urls, id) => urls.some(url =>
    url.includes(`/${MODELS[id].repo}/resolve/${MODELS[id].revision}/`) && url.includes('.onnx_data'));
  // Every file of a model, whatever its version.
  const files = (urls, id) => urls.filter(url => url.includes(`/${MODELS[id].repo}/resolve/`));

  const catalog = { MODELS, CACHE, held, files };
  if (typeof module !== 'undefined') module.exports = catalog;
  else globalThis.catalog = catalog;
})();
