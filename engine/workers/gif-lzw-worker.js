(function () {
  const base = self.location.href;
  importScripts(
    new URL('../core/constants.js', base).href,
    new URL('../core/disposal.js', base).href,
    new URL('../pipeline/lzw-continuous.js', base).href,
    new URL('../pipeline/gif-writer.js', base).href
  );

  const Disposal = self.GifsLabDisposal;
  const GifWriter = self.GifsLabGifWriter;

  self.onmessage = (e) => {
    const { type, jobId, action, payload } = e.data || {};
    if (type !== 'run') return;
    try {
      if (action === 'assembleGif') {
        const {
          width, height, paletteRgb, loop, lossy, neighborTable,
          framesIndexed, rects, delaysCS, disposals
        } = payload;

        const writer = new GifWriter({
          width,
          height,
          paletteRgb: new Uint8Array(paletteRgb),
          loop: loop != null ? loop : 0,
          lossy,
          neighborTable,
          deferredClear: true
        });

        for (let i = 0; i < framesIndexed.length; i++) {
          writer.addFrame({
            pixels: new Uint8Array(framesIndexed[i]),
            rect: rects[i],
            delayCS: delaysCS[i],
            disposal: disposals ? disposals[i] : 1,
            transparent: true,
            transparentIndex: 255
          });
          if (i % 5 === 0 || i === framesIndexed.length - 1) {
            self.postMessage({
              type: 'progress',
              jobId,
              payload: { percent: ((i + 1) / framesIndexed.length) * 100, message: `Muxing GIF frame ${i + 1}/${framesIndexed.length}` }
            });
          }
        }
        const blob = writer.finalize();
        const buf = await blob.arrayBuffer();
        const out = new Uint8Array(buf);
        self.postMessage({ type: 'result', jobId, payload: { bytes: out, size: out.length, type: 'image/gif' } }, [out.buffer]);
        return;
      }
      throw new Error('Unknown gif-lzw action');
    } catch (err) {
      self.postMessage({ type: 'error', jobId, error: err.message || String(err) });
    }
  };
})();
