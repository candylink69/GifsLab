(function (root) {
  function engine() {
    const db = root.GifsLabIDB || root.EngineDB;
    if (!db) throw new Error('GifsLab IDB engine not loaded');
    return db;
  }

  const DBBridge = {
    open() { return engine().open(); },
    init() { return engine().init(); },
    getFolders() { return engine().getFolders(); },

    async getFolder(id) {
      const db = engine();
      if (typeof db.getFolder === 'function') return db.getFolder(id);
      const folders = await db.getFolders();
      return folders.find(f => f.id === id) || null;
    },

    createFolder(name) { return engine().createFolder(name); },

    async renameFolder(id, newName) {
      const db = engine();
      if (typeof db.renameFolder === 'function') return db.renameFolder(id, newName);
      const raw = await db.open();
      return new Promise((resolve, reject) => {
        const tx = raw.transaction('folders', 'readwrite');
        const req = tx.objectStore('folders').get(id);
        req.onsuccess = () => {
          const rec = req.result;
          if (!rec) return resolve(false);
          rec.name = String(newName || rec.name).trim() || rec.name;
          tx.objectStore('folders').put(rec);
        };
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => reject(tx.error);
      });
    },

    getAllPreviews() { return engine().getAllPreviews(); },
    getPreviewsByFolder(folderId) { return engine().getPreviewsByFolder(folderId); },
    getPreview(id) { return engine().getPreview(id); },
    savePreview(folderId, name, blob, meta) { return engine().savePreview(folderId, name, blob, meta); },
    updatePreview(id, patch) { return engine().updatePreview(id, patch); },
    deletePreview(id) { return engine().deletePreview(id); },
    deleteFolder(id) { return engine().deleteFolder(id); }
  };

  root.GifsLabDB = DBBridge;
  if (!root.EngineDB) root.EngineDB = DBBridge;
  if (!root.PreviewerDB) root.PreviewerDB = DBBridge;
})(window);
