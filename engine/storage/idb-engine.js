(function (root) {
  const isWorker = typeof importScripts === 'function';
  const scope = isWorker ? self : window;
  const C = scope.GifsLabEngineConstants;

  const IDBEngine = {
    db: null,

    async open() {
      if (this.db) return this.db;
      return new Promise((resolve, reject) => {
        const req = indexedDB.open(C.IDB_NAME, C.IDB_VERSION);
        req.onupgradeneeded = (e) => {
          const db = e.target.result;
          if (!db.objectStoreNames.contains('folders')) {
            const folders = db.createObjectStore('folders', { keyPath: 'id', autoIncrement: true });
            folders.createIndex('name', 'name', { unique: false });
          }
          if (!db.objectStoreNames.contains('previews')) {
            const previews = db.createObjectStore('previews', { keyPath: 'id', autoIncrement: true });
            previews.createIndex('folderId', 'folderId', { unique: false });
            previews.createIndex('time', 'time', { unique: false });
          }
        };
        req.onsuccess = () => { this.db = req.result; resolve(this.db); };
        req.onerror = () => reject(req.error || new Error('IDB open failed'));
      });
    },

    async init() {
      await this.open();
      const folders = await this.getFolders();
      if (!folders.length) {
        const defaultId = await this.createFolder('My GIFs');
        return defaultId;
      }
      return folders[0].id;
    },

    async getFolders() {
      const db = await this.open();
      return new Promise((resolve, reject) => {
        const tx = db.transaction('folders', 'readonly');
        const req = tx.objectStore('folders').getAll();
        req.onsuccess = () => resolve(req.result || []);
        req.onerror = () => reject(req.error);
      });
    },

    async getFolder(id) {
      const db = await this.open();
      return new Promise((resolve, reject) => {
        const tx = db.transaction('folders', 'readonly');
        const req = tx.objectStore('folders').get(id);
        req.onsuccess = () => resolve(req.result || null);
        req.onerror = () => reject(req.error);
      });
    },

    async createFolder(name) {
      const db = await this.open();
      return new Promise((resolve, reject) => {
        const tx = db.transaction('folders', 'readwrite');
        const req = tx.objectStore('folders').add({ name: String(name || 'New Folder').trim() || 'New Folder', time: Date.now() });
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
    },

    async deleteFolder(id) {
      const db = await this.open();
      const previews = await this.getAllPreviews();
      const toDelete = previews.filter(p => p.folderId === id).map(p => p.id);
      return new Promise((resolve, reject) => {
        const tx = db.transaction(['folders', 'previews'], 'readwrite');
        tx.objectStore('folders').delete(id);
        for (const pid of toDelete) tx.objectStore('previews').delete(pid);
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => reject(tx.error);
      });
    },

    async getAllPreviews() {
      const db = await this.open();
      return new Promise((resolve, reject) => {
        const tx = db.transaction('previews', 'readonly');
        const req = tx.objectStore('previews').getAll();
        req.onsuccess = () => resolve(req.result || []);
        req.onerror = () => reject(req.error);
      });
    },

    async getPreviewsByFolder(folderId) {
      const all = await this.getAllPreviews();
      return all.filter(p => p.folderId === folderId).sort((a, b) => (b.time || 0) - (a.time || 0));
    },

    async getPreview(id) {
      const db = await this.open();
      return new Promise((resolve, reject) => {
        const tx = db.transaction('previews', 'readonly');
        const req = tx.objectStore('previews').get(id);
        req.onsuccess = () => resolve(req.result || null);
        req.onerror = () => reject(req.error);
      });
    },

    async savePreview(folderId, name, blob, meta) {
      const db = await this.open();
      const record = {
        folderId,
        name: name || 'preview.gif',
        blob,
        size: blob ? blob.size : 0,
        meta: meta || {},
        time: Date.now()
      };
      return new Promise((resolve, reject) => {
        const tx = db.transaction('previews', 'readwrite');
        const req = tx.objectStore('previews').add(record);
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
    },

    async updatePreview(id, patch) {
      const db = await this.open();
      const existing = await this.getPreview(id);
      if (!existing) return null;
      const updated = Object.assign({}, existing, patch, { time: Date.now() });
      return new Promise((resolve, reject) => {
        const tx = db.transaction('previews', 'readwrite');
        tx.objectStore('previews').put(updated);
        tx.oncomplete = () => resolve(updated);
        tx.onerror = () => reject(tx.error);
      });
    },

    async deletePreview(id) {
      const db = await this.open();
      return new Promise((resolve, reject) => {
        const tx = db.transaction('previews', 'readwrite');
        tx.objectStore('previews').delete(id);
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => reject(tx.error);
      });
    }
  };

  scope.GifsLabIDB = IDBEngine;
  if (!scope.EngineDB) scope.EngineDB = IDBEngine;
})(this);
