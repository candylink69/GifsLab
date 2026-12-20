(function (root) {
  const isWorker = typeof importScripts === 'function';
  const scope = isWorker ? self : window;
  const C = scope.GifsLabEngineConstants;

  const PhpBridge = {
    baseUrl: C.PHP_BASE_URL,

    async checkServer() {
      try {
        const res = await fetch(`${this.baseUrl}/server/check.php`, { method: 'GET', cache: 'no-store' });
        if (!res.ok) return { ok: false, status: res.status };
        const json = await res.json().catch(() => ({ ok: true }));
        return { ok: true, ...json };
      } catch (e) {
        return { ok: false, error: e.message };
      }
    },

    async saveToGallery(blob, filename, customFolder = '') {
      if (!blob) return { ok: false, error: 'No blob' };
      const safeName = String(filename || 'gifslab.gif').replace(/[\\/:*?"<>|]+/g, '_');
      const folder = customFolder || C.GALLERY_FOLDER;

      // 1. Try PHP direct save (binary POST)
      try {
        const url = `${this.baseUrl}/server/save.php?folder=${encodeURIComponent(folder)}&name=${encodeURIComponent(safeName)}`;
        const res = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': blob.type || 'image/gif' },
          body: blob
        });
        if (res.ok) {
          const json = await res.json().catch(() => ({ ok: true, path: `${folder}/${safeName}` }));
          if (json && json.ok !== false) {
            return { ok: true, path: json.path || `${folder}/${safeName}`, method: 'php' };
          }
        }
      } catch (e) {}

      // 2. Android WebView bridge fallback
      try {
        if (window.Android && typeof window.Android.saveBase64 === 'function') {
          const b64 = await this._blobToBase64(blob);
          const res = window.Android.saveBase64(safeName, b64, folder);
          return { ok: true, path: res || `${folder}/${safeName}`, method: 'android-bridge' };
        }
      } catch (e) {}

      return { ok: false, method: 'none' };
    },

    _blobToBase64(blob) {
      return new Promise((resolve, reject) => {
        const fr = new FileReader();
        fr.onload = () => {
          const res = String(fr.result || '');
          const idx = res.indexOf(',');
          resolve(idx >= 0 ? res.slice(idx + 1) : res);
        };
        fr.onerror = () => reject(fr.error);
        fr.readAsDataURL(blob);
      });
    }
  };

  scope.GifsLabPhpBridge = PhpBridge;
  if (!scope.EnginePhpBridge) scope.EnginePhpBridge = PhpBridge;
})(this);
