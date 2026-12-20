(function (root) {
  const isWorker = typeof importScripts === 'function';
  const scope = isWorker ? self : window;
  const C = scope.GifsLabEngineConstants;

  const FrameStore = {
    memory: new Map(),
    totalBytes: 0,

    async put(key, data) {
      if (data && data.byteLength) this.totalBytes += data.byteLength;
      this.memory.set(key, data);
      if (this.totalBytes > C.MAX_FRAME_CACHE_BYTES) {
        await this.spillToOPFS();
      }
      return key;
    },

    get(key) {
      return this.memory.get(key) || null;
    },

    delete(key) {
      const d = this.memory.get(key);
      if (d && d.byteLength) this.totalBytes = Math.max(0, this.totalBytes - d.byteLength);
      this.memory.delete(key);
    },

    clear() {
      this.memory.clear();
      this.totalBytes = 0;
    },

    async spillToOPFS() {
      if (this.memory.size <= 4) return;
      if (!(navigator.storage && navigator.storage.getDirectory)) return;
      try {
        const root = await navigator.storage.getDirectory();
        const dir = await root.getDirectoryHandle(C.OPFS_ROOT, { create: true });
        const keys = Array.from(this.memory.keys());
        // Spill oldest half to OPFS
        const count = Math.floor(keys.length / 2);
        for (let i = 0; i < count; i++) {
          const k = keys[i];
          const data = this.memory.get(k);
          if (data instanceof Uint8Array || data instanceof Uint8ClampedArray) {
            const fh = await dir.getFileHandle(k, { create: true });
            const w = await fh.createWritable();
            await w.write(data);
            await w.close();
            this.delete(k);
          }
        }
      } catch (e) {}
    }
  };

  scope.GifsLabFrameStore = FrameStore;
})(this);
