(function (root) {
  const isWorker = typeof importScripts === 'function';
  const scope = isWorker ? self : window;
  const C = scope.GifsLabEngineConstants;

  const OPFSEngine = {
    isSupported() {
      return !!(navigator.storage && navigator.storage.getDirectory);
    },

    async getRoot() {
      if (!this.isSupported()) return null;
      const root = await navigator.storage.getDirectory();
      return await root.getDirectoryHandle(C.OPFS_ROOT, { create: true });
    },

    async writeFile(name, blobOrBuffer) {
      const dir = await this.getRoot();
      if (!dir) return false;
      const fh = await dir.getFileHandle(name, { create: true });
      const w = await fh.createWritable();
      await w.write(blobOrBuffer);
      await w.close();
      return true;
    },

    async readFile(name) {
      const dir = await this.getRoot();
      if (!dir) return null;
      try {
        const fh = await dir.getFileHandle(name);
        return await fh.getFile();
      } catch (e) {
        return null;
      }
    },

    async deleteFile(name) {
      const dir = await this.getRoot();
      if (!dir) return false;
      try {
        await dir.removeEntry(name);
        return true;
      } catch (e) {
        return false;
      }
    },

    async clearAll() {
      const dir = await this.getRoot();
      if (!dir) return false;
      try {
        for await (const [name] of dir.entries()) {
          await dir.removeEntry(name);
        }
        return true;
      } catch (e) {
        return false;
      }
    }
  };

  scope.GifsLabOPFS = OPFSEngine;
  if (!scope.EngineOPFS) scope.EngineOPFS = OPFSEngine;
})(this);
