const $ = id => document.getElementById(id);
const narrow = matchMedia('(max-width: 700px)');

const fresh = () => ({ id: crypto.randomUUID(), title: '', updated: Date.now(), messages: [] });

let chats = [];
let current;
let running = null; // AbortController while a reply is being written

function fail(what, error) {
  const line = $($('settings').open ? 'settings-error' : 'error');
  line.textContent = `${what} ${error.message}`;
  line.hidden = false;
}

// All history access goes through here: a failure is shown, and the chat keeps working.
function history(action, ...args) {
  try {
    if (action) store[action](localStorage, ...args);
    chats = store.load(localStorage);
  } catch (error) {
    fail('Chat history is not being saved.', error);
  }
}

const MODELS = { 'p0.1': 'P0.1', 'm0.9': 'M0.9', m1: 'M1', 'm1.1': 'M1.1' };
// Set by the desktop app (web/app/), where models are installed on the computer and all but P0.1 run outside the page.
const desktop = window.desktop;
// 1 . major . secondary (up to two digits), b for beta. BUILD is the number of commits to the web client:
// git rev-list --count HEAD -- web ':!web/app'   (add one for the commit being made)
const VERSION = '1.6.8b';
const BUILD = 64;
const inApp = id => ({ // M0.9 only reads the newest message
  generate: (messages, signal, onStatus) => desktop.generate(id === 'm0.9' ? messages.slice(-1) : messages, signal, onStatus, id),
});
const engine = id => desktop && id !== 'p0.1' ? inApp(id)
  : ({ 'p0.1': window.model, 'm0.9': window.m09, m1: window.m1, 'm1.1': window.m11 })[id];
const NOTICES = {
  'm1.1': 'M1.1 downloads about 820 MB the first time. It can be wrong, and it remembers only recent messages.',
  m1: 'M1 downloads about 820 MB the first time. It can be wrong, and it remembers only recent messages.',
  'p0.1': 'P0.1 is often wrong and only reads your latest message.',
  'm0.9': 'M0.9 can be wrong and agree with false claims. It only reads your latest message.',
};

// On this Mac M0.9 needs its downloaded copy; a website gets it from Hugging Face.
const onThisMac = ['127.0.0.1', 'localhost'].includes(location.hostname);
let m09Missing = false;
let noGpu = false;
let onDisk = []; // the desktop app's models: {id, installed, size}
const installed = id => onDisk.some(model => model.id === id && model.installed);
const GET_ONE = 'Download a model in Settings to start chatting.';
const M09_MISSING = 'M0.9 isn’t downloaded yet. Stop the server, then run: python3 serve.py --get-m09';
const NO_GPU = 'M1.1, M1 and M0.9 need a browser with WebGPU. Switch to P0.1 to send.';
const chosenModel = () => document.querySelector('[name="model"]:checked').value;
let preferred = 'm1.1'; // the model a new chat starts with: the last one picked by hand

// A saved chat opens with the model it last used, if that one works here.
function pickModel(id) {
  const works = desktop ? installed(id) : !(noGpu && id !== 'p0.1') && !(m09Missing && id === 'm0.9');
  const radio = document.querySelector(`[name="model"][value="${id}"]`);
  if (works && radio) radio.checked = true; // a download already under way carries on until something is sent
  refresh();
}

// Send doubles as Stop.
function refresh() {
  const id = chosenModel();
  const missing = desktop ? !installed(id) : (id.startsWith('m1') && noGpu) || (id === 'm0.9' && m09Missing);
  document.body.classList.toggle('busy', Boolean(running));
  $('send').setAttribute('aria-label', running ? 'Stop' : 'Send');
  $('send').disabled = !running && missing;
  $('model-name').textContent = MODELS[id];
  $('model').setAttribute('aria-label', `Model: Spectrum ${MODELS[id]}`);
  $('notice').textContent = missing ? (desktop ? GET_ONE : noGpu ? NO_GPU : M09_MISSING) : NOTICES[id];
}

function element(tag, props) {
  return Object.assign(document.createElement(tag), props);
}

function dayOf(time) {
  const midnight = new Date().setHours(0, 0, 0, 0);
  if (time >= midnight) return 'Today';
  return time >= new Date(midnight).setDate(new Date(midnight).getDate() - 1) ? 'Yesterday' : 'Earlier';
}

function chatRow(chat) {
  const row = element('li', { className: 'chat' });
  const open = element('button', { type: 'button', className: 'open', textContent: chat.title, onclick: () => { show(chat); if (narrow.matches) toggleSide(false); } });
  if (chat.id === current.id) {
    row.classList.add('current');
    open.setAttribute('aria-current', 'true');
  }
  const del = element('button', { type: 'button', className: 'delete', textContent: 'x', onclick: () => drop(chat) });
  del.setAttribute('aria-label', `Delete chat: ${chat.title}`);
  const rename = element('button', { type: 'button', className: 'rename', textContent: '✎', onclick: () => edit(row, chat) });
  rename.setAttribute('aria-label', `Rename chat: ${chat.title}`);
  row.append(open, rename, del);
  return row;
}

// Swaps the chat's name for a text box. Enter or clicking away keeps the new name; Escape does not.
function edit(row, chat) {
  const input = element('input', { className: 'name', value: chat.title, maxLength: 60 });
  input.setAttribute('aria-label', 'Chat name');
  let done = false;
  const finish = (keepIt, refocus) => {
    if (done) return; // removing the box also blurs it
    done = true;
    const title = input.value.trim();
    if (keepIt && title && title !== chat.title) {
      chat.title = title;
      if (chat.id === current.id) current.title = title; // or the next save would bring the old name back
      history('save', chat);
    }
    // A click elsewhere must land first, and drawing the list again would swallow it.
    if (refocus) {
      renderChats();
      $('chats').querySelector('.current .open')?.focus();
    } else setTimeout(renderChats, 200);
  };
  input.onkeydown = event => {
    if (event.isComposing || (event.key !== 'Enter' && event.key !== 'Escape')) return;
    event.preventDefault();
    event.stopPropagation(); // Escape must not also close the side panel
    finish(event.key === 'Enter', true);
  };
  input.onblur = () => finish(true, false);
  row.replaceChildren(input);
  input.focus();
  input.select();
}

function renderChats() {
  $('chats').replaceChildren();
  for (const [day, group] of Map.groupBy(chats, chat => dayOf(chat.updated))) {
    const list = element('ul', {});
    list.append(...group.map(chatRow));
    $('chats').append(element('h2', { textContent: day }), list);
  }
}

function mark() {
  const logo = element('pre', { className: 'mark', textContent: art.mark });
  logo.setAttribute('aria-hidden', 'true');
  return logo;
}

function copyButton(read, label) {
  const button = element('button', { type: 'button', className: 'copy', textContent: '[copy]' });
  button.setAttribute('aria-label', label);
  let timer;
  button.onclick = async () => {
    try {
      await navigator.clipboard.writeText(read());
    } catch (error) {
      return fail('The text was not copied.', error);
    }
    button.textContent = '[copied]';
    button.setAttribute('aria-label', 'Copied');
    clearTimeout(timer);
    timer = setTimeout(() => {
      button.textContent = '[copy]';
      button.setAttribute('aria-label', label);
    }, 1500);
  };
  return button;
}

// Nodes for a piece of prose. Everything goes in as text, never as HTML.
function marked(text) {
  return code.inline(text).map(piece => {
    if (typeof piece === 'string') return piece;
    const node = element(piece.tag);
    node.append(...(piece.tag === 'strong' ? marked(piece.text) : [piece.text]));
    return node;
  });
}

function table([head, ...rows]) {
  const row = (tag, cells) => {
    const tr = element('tr', {});
    tr.append(...cells.map(cell => {
      const td = element(tag);
      td.append(...marked(cell));
      return td;
    }));
    return tr;
  };
  const top = element('thead', {});
  top.append(row('th', head));
  const body = element('tbody', {});
  body.append(...rows.map(cells => row('td', cells)));
  const grid = element('table', {});
  grid.append(top, body);
  const box = element('div', { className: 'table', tabIndex: 0 }); // a wide table scrolls by itself
  box.append(grid);
  return box;
}

// Shows a reply, with code in its own box, tables as tables, and bold and inline code.
function write(text, content) {
  text.raw = content; // what [copy] takes
  text.replaceChildren(...code.blocks(content).flatMap((part, i) => {
    if (!part) return [];
    if (i % 2 === 0) return code.tables(part).flatMap(piece => (typeof piece === 'string' ? marked(piece) : table(piece)));
    const box = element('div', { className: 'code' });
    box.append(element('pre', { textContent: part, tabIndex: 0 }), copyButton(() => part, 'Copy code'));
    return [box];
  }));
}

const tokenCount = n => `${n} ${n === 1 ? 'token' : 'tokens'}`;
const thoughtLine = ({ seconds, tokens }) => `Thought for ${seconds}s | ${tokenCount(tokens)}`;

// Returns the element holding the text, so a reply can grow in place.
function addMessage({ role, content, thought }) {
  const item = element('li', { className: role });
  const text = element('div', { className: 'text', textContent: content });
  if (role === 'assistant') write(text, content);
  item.append(element('span', { className: 'hidden', textContent: role === 'user' ? 'You: ' : 'Spectrum: ' }), text, copyButton(() => text.raw ?? text.textContent, role === 'user' ? 'Copy your message' : 'Copy response'));
  if (role === 'assistant') {
    item.prepend(mark());
    text.before(element('p', { className: 'meta', textContent: thought ? thoughtLine(thought) : '', hidden: !thought }));
  }
  $('messages').append(item);
  $('empty').hidden = true;
  return text;
}

const toBottom = () => { $('log').scrollTop = $('log').scrollHeight; };

function show(chat) {
  running?.abort();
  closeFind();
  current = chat;
  pickModel(chat.model ?? preferred); // chats from before this was saved have no model
  $('messages').replaceChildren();
  $('empty').hidden = chat.messages.length > 0;
  chat.messages.forEach(addMessage);
  renderChats();
  toBottom();
  $('input').focus();
}

function ask(title, about, keepLabel, deleteLabel, remove) {
  $('confirm-title').textContent = title;
  $('confirm-name').textContent = about;
  $('confirm-keep').textContent = keepLabel;
  $('confirm-delete').textContent = deleteLabel;
  $('confirm').returnValue = '';
  $('confirm').onclose = () => { if ($('confirm').returnValue === 'delete') remove(); };
  $('confirm').showModal();
}

const drop = chat => ask('Delete this chat?', chat.title, 'Keep chat', 'Delete chat', () => erase(chat));

function erase(chat) {
  chat.deleted = true;
  if (chat.id === current.id) current.deleted = true;
  history('remove', chat.id);
  if (chat.id === current.id) show(fresh());
  else renderChats();
}

function keep(chat) {
  if (chat.deleted) return;
  chat.updated = Date.now();
  history('save', chat);
  renderChats();
}

async function send(text) {
  const chat = current;
  const stop = running = new AbortController();
  $('error').hidden = true;
  refresh();

  chat.title ||= text.slice(0, 40);
  chat.messages.push({ role: 'user', content: text });
  chat.model = chosenModel();
  addMessage(chat.messages.at(-1));
  keep(chat);

  const bubble = addMessage({ role: 'assistant', content: '' });
  const meta = bubble.parentElement.querySelector('.meta');
  // The web engines report each token. Elsewhere (P0.1, the desktop app) each piece is one.
  let tokens = 0;
  let counted = false;
  let started = performance.now();
  const count = () => { meta.textContent = `Thinking for ${Math.floor((performance.now() - started) / 1000)}s | ${tokenCount(tokens)}`; };
  const onToken = () => { counted = true; tokens++; count(); };
  meta.hidden = false;
  count();
  const clock = setInterval(count, 250); // the seconds go up even when no token arrives
  bubble.parentElement.classList.add('writing', 'thinking'); // writing: no copying half a reply
  $('announce').textContent = 'Thinking';
  toBottom();
  let reply = '';
  try {
    for await (const piece of engine(chosenModel()).generate(chat.messages, stop.signal, status => {
      if (status === 'Thinking') started = performance.now(); // loading does not count as thinking
      if (!reply) bubble.textContent = status === 'Thinking' ? '' : status; // download and loading progress
    }, onToken)) {
      if (!counted) { tokens++; count(); }
      reply = (reply + piece).trimStart();
      if (!reply) continue; // nothing to see yet, so keep showing Thinking
      // Follow the reply only if the reader has not scrolled up.
      const log = $('log');
      const atBottom = log.scrollHeight - log.scrollTop - log.clientHeight < 40;
      write(bubble, reply);
      bubble.parentElement.classList.remove('thinking');
      if (atBottom) toBottom();
    }
  } catch (error) {
    fail('Spectrum couldn’t reply.', error);
  }

  clearInterval(clock);
  bubble.parentElement.classList.remove('writing');
  if (reply) {
    const thought = { seconds: Math.max(1, Math.round((performance.now() - started) / 1000)), tokens };
    meta.textContent = thoughtLine(thought);
    chat.messages.push({ role: 'assistant', content: reply, thought });
    $('announce').textContent = reply;
    keep(chat);
  } else {
    bubble.parentElement.remove();
  }
  if (running === stop) {
    running = null;
    refresh();
  }
}

$('form').onsubmit = event => {
  event.preventDefault();
  if (running) return running.abort();
  const text = $('input').value.trim();
  if (!text || $('send').disabled) return;
  $('input').value = '';
  fitInput();
  send(text);
};

$('input').onkeydown = event => {
  if (event.key !== 'Enter' || event.shiftKey || event.isComposing) return;
  event.preventDefault();
  if (!running) $('form').requestSubmit();
};

function fitInput() {
  const input = $('input');
  input.style.height = '';
  if (input.scrollHeight > input.clientHeight) input.style.height = `${input.scrollHeight}px`;
}
$('input').oninput = fitInput;
addEventListener('resize', fitInput);

// Model menu
function toggleModels(open) {
  $('models').hidden = !open;
  if (document.querySelector('#more :checked')) $('more').open = true; // never hide the chosen one
  $('model').setAttribute('aria-expanded', open);
  if (open) document.querySelector('[name="model"]:checked').focus();
}
$('model').onclick = () => toggleModels($('models').hidden);
$('models').onchange = () => {
  running?.abort();
  preferred = chosenModel();
  if (chosenModel() !== 'p0.1') bigModel.use(chosenModel()); // stop getting the one just left
  refresh();
};
// Arrow keys also "click" a radio, with detail 0: only a real click closes the menu.
$('models').onclick = event => { if (event.detail && event.target.closest('label')) { toggleModels(false); $('input').focus(); } };
document.addEventListener('pointerdown', event => {
  if (!event.target.closest('#models, #model')) toggleModels(false);
});

// Side panels
function toggleSide(open) {
  document.body.classList.toggle('side-closed', !open);
  $('side-toggle').setAttribute('aria-expanded', open);
  $('scrim').hidden = !(open && narrow.matches);
}
$('side-toggle').onclick = () => toggleSide(document.body.classList.contains('side-closed'));
$('scrim').onclick = () => toggleSide(false);
narrow.onchange = () => toggleSide(!narrow.matches);

// The property alone can exist on a device with no usable graphics chip, so ask for one.
if (!desktop) Promise.resolve(navigator.gpu?.requestAdapter()).catch(() => null).then(adapter => {
  $('gpu').textContent = adapter ? '✓ WebGPU is supported' : '✗ WebGPU is not supported';
  $('gpu').className = adapter ? 'yes' : 'no';
});

// Settings is a window over the page. The browser handles Escape and keeps the keyboard inside it.
$('settings-open').onclick = () => {
  if (narrow.matches) toggleSide(false);
  $('settings-error').hidden = true;
  $('settings').showModal();
  showStored();
};
$('settings-close').onclick = () => $('settings').close();
$('settings').onclick = ({ target }) => { if (target === $('settings')) $('settings').close(); }; // beside the window
$('settings').onclose = () => (narrow.matches ? $('side-toggle') : $('settings-open')).focus();

// Settings: the models this browser has downloaded
async function cached() {
  const cache = await caches.open(catalog.CACHE);
  return { cache, urls: (await cache.keys()).map(request => request.url) };
}

async function showStored() {
  if (desktop) return updateDesktop();
  if (!$('settings').open) return;
  let urls = [];
  try {
    ({ urls } = await cached());
  } catch { /* no cache here: everything counts as not downloaded */ }
  for (const row of $('stored').children) {
    const id = row.dataset.model;
    const model = catalog.MODELS[id];
    const coming = model && bigModel.state(id);
    let text;
    let action = '';
    if (!model) text = 'Small. Loads with the page.';
    else if (model.folder && onThisMac) text = m09Missing ? 'Not downloaded on this Mac' : 'Kept on this Mac by serve.py';
    else if (coming) [text, action] = [coming.text, coming.cancellable ? 'Cancel' : ''];
    else if (catalog.held(urls, id)) [text, action] = [`Downloaded, ${model.size}`, 'Delete'];
    else if (noGpu) text = 'Needs WebGPU';
    else [text, action] = [`Not downloaded, ${model.size}`, 'Download'];
    row.querySelector('small').textContent = text;
    const button = row.querySelector('button');
    button.textContent = action;
    button.hidden = !action;
    button.setAttribute('aria-label', `${action} Spectrum ${model?.name}`);
  }
}

async function deleteModel(id) {
  if (chosenModel() === id) running?.abort();
  bigModel.forget(id);
  try {
    const { cache, urls } = await cached();
    await Promise.all(catalog.files(urls, id).map(url => cache.delete(url)));
  } catch (error) {
    fail('The model was not deleted.', error);
  }
  showStored();
}

$('stored').onclick = ({ target }) => {
  if (target.tagName !== 'BUTTON') return;
  const id = target.closest('li').dataset.model;
  const { name, size } = catalog.MODELS[id];
  if (target.textContent === 'Cancel') bigModel.cancel(id);
  else if (target.textContent === 'Delete') {
    ask(`Delete Spectrum ${name}?`, `Using it again means downloading ${size} again.`, 'Keep model', 'Delete model', () => deleteModel(id));
  } else {
    $('settings-error').hidden = true;
    bigModel.download(id).catch(error => {
      if (!error.message.includes('cancelled')) fail(`Spectrum ${name} was not downloaded.`, error);
    });
  }
};
bigModel.watch(showStored);

// The desktop app keeps its models as files on the computer, and ships with none.
const downloads = new Map(); // id → {stop, fraction} while it is downloading
const ABOUT_INSTALLED = {
  'm1.1': 'Our best. Better at code and sums', m1: 'Simple chat, remembers recent messages',
  'm0.9': 'One short question at a time', 'p0.1': 'Tiny experiment, often wrong',
};
const megabytes = bytes => `${Math.max(1, Math.round(bytes / 1e6))} MB`;

function drawDesktop() {
  $('no-models').hidden = !onDisk.length || onDisk.some(model => model.installed); // an empty list means it could not be checked
  for (const { id, installed: here, size } of onDisk) {
    const row = $('stored').querySelector(`[data-model="${id}"]`);
    const radio = document.querySelector(`[name="model"][value="${id}"]`);
    if (!row || !radio) continue;
    const coming = downloads.get(id);
    row.querySelector('small').textContent = coming ? `Downloading ${Math.round(coming.fraction * 100)}%`
      : `${here ? 'Installed' : 'Not downloaded'}, ${megabytes(size)}`;
    const button = row.querySelector('button');
    button.textContent = coming ? 'Cancel' : here ? 'Uninstall' : 'Download';
    button.hidden = false;
    button.setAttribute('aria-label', `${button.textContent} Spectrum ${MODELS[id]}`);
    radio.disabled = !here;
    radio.closest('label').querySelector('small').textContent = here
      ? ABOUT_INSTALLED[id] : 'Not downloaded';
  }
  // Never leave a model chosen that is not there, if another one is.
  const ready = onDisk.find(model => model.installed);
  if (ready && !installed(chosenModel())) document.querySelector(`[name="model"][value="${ready.id}"]`).checked = true;
  refresh();
}

async function updateDesktop() {
  try {
    onDisk = await desktop.models();
  } catch (error) {
    fail('The installed models could not be checked.', error);
  }
  drawDesktop();
}

async function getModel(id) {
  const coming = { stop: new AbortController(), fraction: 0 };
  downloads.set(id, coming);
  drawDesktop();
  try {
    await desktop.download(id, fraction => { coming.fraction = fraction; drawDesktop(); }, coming.stop.signal);
  } catch (error) {
    if (!coming.stop.signal.aborted) fail(`Spectrum ${MODELS[id]} was not downloaded.`, error);
  }
  downloads.delete(id);
  if (id === 'p0.1') model.forget();
  updateDesktop();
}

async function uninstall(id) {
  if (chosenModel() === id) running?.abort();
  try {
    await desktop.uninstall(id);
    if (id === 'p0.1') model.forget();
  } catch (error) {
    fail(`Spectrum ${MODELS[id]} was not uninstalled.`, error);
  }
  updateDesktop();
}

if (desktop) $('stored').onclick = ({ target }) => {
  if (target.tagName !== 'BUTTON') return;
  const id = target.closest('li').dataset.model;
  if (downloads.has(id)) return downloads.get(id).stop.abort();
  if (!installed(id)) {
    $('settings-error').hidden = true;
    return getModel(id);
  }
  const size = megabytes(onDisk.find(model => model.id === id).size);
  ask(`Uninstall Spectrum ${MODELS[id]}?`, `Using it again means downloading ${size} again.`, 'Keep model', 'Uninstall', () => uninstall(id));
};

document.addEventListener('keydown', event => {
  if (event.key !== 'Escape' || $('confirm').open || $('settings').open) return;
  if (!$('models').hidden) { toggleModels(false); $('model').focus(); }
  else if (!$('scrim').hidden) toggleSide(false);
});

// The desktop app has no browser around it, so it needs its own Cmd+F and Cmd+, (websites keep the browser's).
let hits = [];
let at = 0;

function findAll(needle) {
  const found = [];
  for (const text of needle ? $('messages').querySelectorAll('.text') : []) {
    const nodes = [];
    const walker = document.createTreeWalker(text, NodeFilter.SHOW_TEXT,
      node => (node.parentElement.closest('button') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT));
    while (walker.nextNode()) nodes.push(walker.currentNode);
    const all = nodes.map(node => node.data).join('').toLowerCase(); // so a match can cross bold or code
    const place = index => {
      for (const node of nodes) {
        if (index <= node.length) return [node, index];
        index -= node.length;
      }
    };
    for (let i = all.indexOf(needle); i >= 0; i = all.indexOf(needle, i + needle.length)) {
      const range = new Range();
      range.setStart(...place(i));
      range.setEnd(...place(i + needle.length));
      found.push(range);
    }
  }
  return found;
}

// Scrolls the chat (and a long code line) to the match. scrollIntoView would move the whole layout too.
function reveal(range) {
  const code = range.startContainer.parentElement.closest('pre');
  if (code) code.scrollLeft += range.getBoundingClientRect().left - code.getBoundingClientRect().left - code.clientWidth / 2;
  const log = $('log');
  log.scrollTop += range.getBoundingClientRect().top - log.getBoundingClientRect().top - log.clientHeight / 2;
}

// Looks again each time, because a reply may still be growing.
function find(step) {
  const needle = $('find-text').value.toLowerCase();
  hits = findAll(needle);
  at = hits.length ? (at + step + hits.length) % hits.length : 0;
  CSS.highlights.set('find', new Highlight(...hits));
  CSS.highlights.set('find-now', new Highlight(...hits.slice(at, at + 1)));
  if (hits[at]) reveal(hits[at]);
  $('find-count').textContent = needle ? `${hits.length ? at + 1 : 0} of ${hits.length}` : '';
}

function closeFind() {
  if ($('find').hidden) return;
  $('find').hidden = true;
  CSS.highlights.delete('find');
  CSS.highlights.delete('find-now');
  $('input').focus();
}

if (desktop) document.addEventListener('keydown', event => {
  if (!event.metaKey || event.altKey || event.shiftKey || $('confirm').open) return;
  if (event.key === ',') {
    event.preventDefault();
    if (!$('settings').open) $('settings-open').onclick();
  } else if (event.key.toLowerCase() === 'f' && !$('settings').open) {
    event.preventDefault();
    $('find').hidden = false;
    $('find-text').select();
    at = 0;
    find(0);
  }
});
$('find-text').oninput = () => { at = 0; find(0); };
$('find-text').onkeydown = event => {
  if (event.key === 'Enter') find(event.shiftKey ? -1 : 1);
  else if (event.key === 'Escape') closeFind();
  else return;
  event.preventDefault();
};
$('find-close').onclick = closeFind;

// The desktop app has its own version and build, which it hands over as desktop.version.
const shown = desktop ? desktop.version : `${VERSION} (${BUILD})`;
$('version').textContent = shown ? `Version ${shown}` : '';

// Theme settings
function accentOption(name) {
  const label = element('label', {});
  label.style.setProperty('--swatch', `var(--${name})`);
  label.append(element('input', { type: 'radio', name: 'accent', value: name }), element('span', { textContent: name[0].toUpperCase() + name.slice(1) }));
  return label;
}
function fillTheme() {
  const accents = theme.THEMES[theme.settings.theme];
  $('accent-group').hidden = !accents.length; // Black and White are grayscale
  $('accents').replaceChildren(...accents.map(accentOption));
  for (const input of $('theme-form').querySelectorAll('input')) {
    const value = theme.settings[input.name];
    if (input.type === 'radio') input.checked = input.value === value;
    else input.value = value;
  }
}
$('theme-form').oninput = ({ target }) => {
  theme.set({ [target.name]: target.value });
  if (target.name === 'theme') fillTheme(); // each theme has its own accents
};
$('theme-form').onsubmit = event => event.preventDefault();
$('theme-reset').onclick = () => { theme.reset(); fillTheme(); };

$('new').onclick = () => { show(fresh()); if (narrow.matches) toggleSide(false); };

toggleSide(!narrow.matches);
// The start screen's logo. Its light leans toward the pointer.
$('art').textContent = art.logo();
document.querySelector('.brand .mark').textContent = art.mark;

// The box that offers the Mac app. No link until the app is released, so until then only this Mac shows it.
const DOWNLOAD = '';
if (!desktop && (DOWNLOAD || ['127.0.0.1', 'localhost'].includes(location.hostname))) {
  document.querySelector('#get .mark').textContent = art.mark;
  if (DOWNLOAD) $('get-link').href = DOWNLOAD;
  else $('get-link').title = 'No download yet: the app is not released';
  $('get').hidden = false;
}
$('log').onpointermove = event => {
  if ($('empty').hidden) return;
  const box = $('art').getBoundingClientRect();
  const x = event.clientX - box.left - box.width / 2;
  const y = event.clientY - box.top - box.height / 2;
  // Zero straight across and straight up, so the light never jumps from side to side.
  $('art').textContent = art.logo(50 * x * y / (x * x + y * y || 1));
};
$('log').onpointerleave = () => { $('art').textContent = art.logo(); };

fillTheme();
refresh();
history();
show(fresh());
if (!onThisMac) {
  NOTICES['m0.9'] = 'M0.9 downloads about 820 MB the first time. It can be wrong and agree with false claims.';
  refresh();
}
if (desktop) {
  // No WebGPU needed, and no downloads through a browser.
  $('gpu').parentElement.hidden = true;
  NOTICES['m1.1'] = NOTICES.m1 = 'It can be wrong, and it remembers only recent messages.';
  NOTICES['m0.9'] = 'M0.9 can be wrong and agree with false claims. It only reads your latest message.';
  updateDesktop();
}
// A browser can offer WebGPU and still find no graphics chip to use, so ask before anyone downloads M0.9.
else Promise.all([m09.available(), navigator.gpu?.requestAdapter().catch(() => null)]).then(([found, chip]) => {
  noGpu = !chip;
  m09Missing = !found || noGpu;
  if (noGpu) {
    preferred = 'p0.1';
    document.querySelector('[name="model"][value="p0.1"]').checked = true; // start on one that works
    $('m11-about').textContent = $('m1-about').textContent = $('m09-about').textContent = 'Needs WebGPU';
    $('no-gpu').showModal();
  } else if (!found) {
    $('m09-about').textContent = 'Not downloaded yet';
  }
  refresh();
});
if (!desktop) model.load().catch(() => {}); // get ready early; if this fails, sending tries again and shows why
