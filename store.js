// Chat history, kept in localStorage.
(() => {
  const KEY = 'spectrum.chats';

  // Throws on unreadable data, so save() can never write over it.
  function load(storage) {
    const chats = JSON.parse(storage.getItem(KEY) ?? '[]');
    if (!Array.isArray(chats) || !chats.every(c => c && Array.isArray(c.messages))) {
      throw new Error('Saved history is not in the expected format.');
    }
    return chats.sort((a, b) => b.updated - a.updated);
  }

  // Both re-read first, so a second open tab does not wipe the first tab's chats.
  const write = (storage, chats) => storage.setItem(KEY, JSON.stringify(chats));
  const remove = (storage, id) => write(storage, load(storage).filter(c => c.id !== id));
  const save = (storage, chat) => write(storage, [chat, ...load(storage).filter(c => c.id !== chat.id)]);

  const api = { load, save, remove };
  if (typeof module !== 'undefined') module.exports = api;
  else window.store = api;
})();
