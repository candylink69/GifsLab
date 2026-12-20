(function (root) {
  function isWebView() {
    const ua = navigator.userAgent || '';
    return /wv/i.test(ua) || location.protocol === 'file:';
  }

  function blobToDataUrl(blob) {
    return new Promise((resolve, reject) => {
      const fr = new FileReader();
      fr.onload = () => resolve(fr.result);
      fr.onerror = () => reject(fr.error || new Error('Read failed'));
      fr.readAsDataURL(blob);
    });
  }

  function triggerAnchor(url, filename, revoke) {
    const a = document.createElement('a');
    a.href = url;
    a.download = filename || 'gifslab.gif';
    a.rel = 'noopener';
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      try { a.remove(); } catch (e) {}
      if (revoke) {
        try { URL.revokeObjectURL(url); } catch (e) {}
      }
    }, 15000);
  }

  async function exportBlob(blob, filename, customFolder = '') {
    if (!blob) return { method: 'failed', error: 'No blob' };
    const safeName = String(filename || 'gifslab.gif').replace(/[\\/:*?"<>|]+/g, '_');

    // 1) PHP bridge (direct to Movies/GifsLab or custom folder)
    try {
      const php = root.GifsLabPhpBridge || root.EnginePhpBridge;
      if (php && typeof php.saveToGallery === 'function') {
        const res = await php.saveToGallery(blob, safeName, customFolder);
        if (res && res.ok) {
          return { method: 'php', res, path: res.path || safeName };
        }
      }
    } catch (e) {}

    // 2) Android WebView bridge
    try {
      if (root.Android && typeof root.Android.saveBase64 === 'function') {
        const b64 = await blobToDataUrl(blob);
        const cleanB64 = b64.includes(',') ? b64.slice(b64.indexOf(',') + 1) : b64;
        const res = root.Android.saveBase64(safeName, cleanB64, customFolder || 'Movies/GifsLab');
        return { method: 'android-bridge', path: res || safeName };
      }
    } catch (e) {}

    // 3) WebView / file protocol: data URL anchor
    try {
      if (isWebView()) {
        const dataUrl = await blobToDataUrl(blob);
        triggerAnchor(dataUrl, safeName, false);
        return { method: 'data-url', path: safeName };
      }

      // 4) Standard browser: blob anchor
      const url = URL.createObjectURL(blob);
      triggerAnchor(url, safeName, true);
      return { method: 'blob-anchor', path: safeName };
    } catch (e) {
      return { method: 'failed', error: e.message };
    }
  }

  async function exportViaDataUrl(blob, filename) {
    const dataUrl = await blobToDataUrl(blob);
    triggerAnchor(dataUrl, filename || 'gifslab.gif', false);
    return { method: 'data-url' };
  }

  function tryShare(blob, filename) {
    try {
      if (!navigator.share) return false;
      const file = new File([blob], filename || 'gifslab.gif', { type: blob.type || 'image/gif' });
      if (navigator.canShare && !navigator.canShare({ files: [file] })) return false;
      const p = navigator.share({ files: [file], title: filename || 'GifsLab GIF' });
      if (p && p.catch) p.catch(() => {});
      return true;
    } catch (e) {
      return false;
    }
  }

  const DownloadBridge = {
    exportBlob,
    exportViaDataUrl,
    tryShare,
    isWebView,
    saveToGallery(blob, filename, customFolder) {
      return exportBlob(blob, filename, customFolder);
    }
  };

  root.GifsLabDownload = DownloadBridge;
  if (!root.PreviewerDownload) root.PreviewerDownload = DownloadBridge;
})(window);
