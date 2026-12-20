(function () {
  const base = self.location.href;
  importScripts(
    new URL('../core/constants.js', base).href,
    new URL('../utils/color.js', base).href,
    new URL('../core/palette.js', base).href,
    new URL('../core/dither.js', base).href
  );

  const Palette = self.GifsLabPalette;
  const Dither = self.GifsLabDither;

  self.onmessage = (e) => {
    const { type, jobId, action, payload } = e.data || {};
    if (type !== 'run') return;
    try {
      if (action === 'buildPalette') {
        const { frames, width, height, maxColors } = payload;
        const pal = Palette.buildGlobalPalette(frames, width, height, { maxColors });
        const neighbors = Palette.buildNeighborTable(pal);
        self.postMessage({ type: 'result', jobId, payload: { palette: pal, neighbors } });
        return;
      }
      if (action === 'quantizeFrame') {
        const { rgba, width, height, paletteRgb, ditherMode, ditherStrength, anchoredMask } = payload;
        const paletteObj = { size: 255, transparentIndex: 255, rgb: new Uint8Array(paletteRgb) };
        const lookup = Palette.createLookupCache(paletteObj);
        const indexed = Dither.applyFrame(rgba, width, height, paletteObj, lookup, {
          mode: ditherMode,
          strength: ditherStrength,
          anchoredMask: anchoredMask ? new Uint8Array(anchoredMask) : null
        });
        self.postMessage({ type: 'result', jobId, payload: { indexed } }, [indexed.buffer]);
        return;
      }
      throw new Error('Unknown quant-dither action');
    } catch (err) {
      self.postMessage({ type: 'error', jobId, error: err.message || String(err) });
    }
  };
})();
