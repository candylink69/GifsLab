(function (root) {
  const isWorker = typeof importScripts === 'function';
  const scope = isWorker ? self : window;
  const C = scope.GifsLabEngineConstants;
  const Color = scope.GifsLabColor;
  const Disposal = scope.GifsLabDisposal;

  const DeltaAnalyzer = {
    /**
     * Fuzzy CIELAB/RGB delta between two RGBA frames on dirty tiles.
     * Decides which pixels can safely become transparent (unchanged) to maximize LZW compression.
     */
    analyzeRawFrameDelta(prevRgba, curRgba, width, height, opts = {}) {
      const tileSize = opts.tileSize || C.TILE_SIZE;
      const threshold = opts.cielabThreshold != null ? opts.cielabThreshold : C.DELTA_CIELAB_THRESHOLD_DEFAULT;
      const threshold2 = threshold * threshold * 0.0001; // normalized OKLab threshold

      const changedMask = new Uint8Array(width * height);
      const tilesX = Math.ceil(width / tileSize);
      const tilesY = Math.ceil(height / tileSize);

      let minX = width, minY = height, maxX = -1, maxY = -1;
      let changedPixels = 0;

      // Precompute coarse RGB threshold
      const rgbThresh2 = threshold * threshold * 18;

      for (let ty = 0; ty < tilesY; ty++) {
        const y0 = ty * tileSize;
        const y1 = Math.min(height, y0 + tileSize);
        for (let tx = 0; tx < tilesX; tx++) {
          const x0 = tx * tileSize;
          const x1 = Math.min(width, x0 + tileSize);
          let tileDirty = false;

          // Quick pass
          for (let y = y0; y < y1; y++) {
            const rowOff = y * width;
            for (let x = x0; x < x1; x++) {
              const idx = rowOff + x;
              const p = idx * 4;
              const dr = curRgba[p] - prevRgba[p];
              const dg = curRgba[p + 1] - prevRgba[p + 1];
              const db = curRgba[p + 2] - prevRgba[p + 2];
              const alphaDiff = Math.abs(curRgba[p + 3] - prevRgba[p + 3]);

              let changed = false;
              if (alphaDiff > 24) {
                changed = true;
              } else if (dr * dr * 2 + dg * dg * 4 + db * db * 3 > rgbThresh2) {
                // Perceptual check in OKLab
                const dOklab = Color.deltaE2Oklab(
                  prevRgba[p], prevRgba[p + 1], prevRgba[p + 2],
                  curRgba[p], curRgba[p + 1], curRgba[p + 2]
                );
                if (dOklab > threshold2) changed = true;
              }
              if (changed) {
                changedMask[idx] = 1;
                changedPixels++;
                tileDirty = true;
                if (x < minX) minX = x;
                if (y < minY) minY = y;
                if (x > maxX) maxX = x;
                if (y > maxY) maxY = y;
              }
            }
          }
        }
      }

      if (changedPixels === 0) {
        return {
          exactSame: true,
          rect: { x: 0, y: 0, w: 1, h: 1 },
          changedMask: null,
          changedPixels: 0
        };
      }

      const rect = {
        x: minX,
        y: minY,
        w: Math.max(1, maxX - minX + 1),
        h: Math.max(1, maxY - minY + 1)
      };

      return {
        exactSame: false,
        rect,
        changedMask,
        changedPixels
      };
    },

    /**
     * Post-index delta using Disposal state machine.
     */
    analyzeIndexedDelta(prevIndexed, curIndexed, width, height, opts = {}) {
      return Disposal.analyzeFrameDelta(prevIndexed, curIndexed, width, height, opts);
    }
  };

  scope.GifsLabDeltaAnalyzer = DeltaAnalyzer;
})(this);
