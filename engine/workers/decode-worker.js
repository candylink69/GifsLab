(function () {
  const base = self.location.href;
  importScripts(
    new URL('../core/constants.js', base).href,
    new URL('../utils/time.js', base).href,
    new URL('../utils/color.js', base).href,
    new URL('../utils/bitrate.js', base).href,
    new URL('../utils/logger.js', base).href,
    new URL('../pipeline/timeline.js', base).href
  );

  // Worker me DOM (<video>, document) available nahi hota.
  // Isliye video decoding main thread (engine.js) me hoti hai.
  // Yahan sirf image sequence decoding safe hai (createImageBitmap + OffscreenCanvas).

  async function handleDecodeImages(payload, jobId) {
    const { files } = payload;
    const frames = [];
    let width = 0, height = 0;

    for (let i = 0; i < files.length; i++) {
      const bmp = await createImageBitmap(files[i]);
      if (!width) { width = bmp.width; height = bmp.height; }

      const canvas = new OffscreenCanvas(bmp.width, bmp.height);
      const ctx = canvas.getContext('2d');
      ctx.drawImage(bmp, 0, 0);
      const id = ctx.getImageData(0, 0, bmp.width, bmp.height);

      frames.push({
        index: i,
        rgba: new Uint8ClampedArray(id.data),
        width: bmp.width,
        height: bmp.height
      });

      bmp.close();

      if (jobId) {
        self.postMessage({
          type: 'progress',
          jobId,
          payload: {
            percent: ((i + 1) / files.length) * 100,
            message: `Decoding image ${i + 1}/${files.length}`
          }
        });
      }
    }

    return { width, height, frames };
  }

  self.onmessage = async (e) => {
    const { type, jobId, action, payload } = e.data || {};
    if (type !== 'run') return;

    try {
      if (action === 'decodeImages') {
        const result = await handleDecodeImages(payload, jobId);
        self.postMessage({ type: 'result', jobId, payload: result });
        return;
      }

      if (action === 'loadMetadata' || action === 'decodeVideoRange') {
        throw new Error('Video DOM decoding must run on main thread (see engine.js)');
      }

      throw new Error('Unknown decode action: ' + action);
    } catch (err) {
      self.postMessage({ type: 'error', jobId, error: err.message || String(err) });
    }
  };
})();
