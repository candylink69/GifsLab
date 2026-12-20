(function (root) {
  const isWorker = typeof importScripts === 'function';
  const scope = isWorker ? self : window;
  const C = scope.GifsLabEngineConstants;

  /**
   * GIF89a Disposal State Machine + Sub-Rect Optimizer:
   * - Determines disposal method (1 keep / 2 background / 3 previous)
   * - Shrinks changed region to tight bounding box
   * - Exact duplicate frames -> 1x1 pixel
   * - Handles loop boundary closure
   */
  const Disposal = {
    /**
     * @param {Uint8Array} prevIndexed Previous frame indexed pixels
     * @param {Uint8Array} curIndexed Current frame indexed pixels
     * @param {number} width
     * @param {number} height
     * @param {object} opts
     * @returns {object} { unchanged, rect:{x,y,w,h}, disposal, transparentIndex, changedMask }
     */
    analyzeFrameDelta(prevIndexed, curIndexed, width, height, opts = {}) {
      const tileSize = opts.tileSize || C.TILE_SIZE;
      const transparentIndex = C.GIF_TRANSPARENT_INDEX;
      const exactSame = prevIndexed && Disposal._isExactDuplicate(prevIndexed, curIndexed);

      if (!prevIndexed) {
        // First frame: full image, disposal keep
        return {
          unchanged: false,
          isFirst: true,
          rect: { x: 0, y: 0, w: width, h: height },
          disposal: C.DISPOSAL_KEEP,
          transparentIndex,
          changedMask: null,
          exactSame: false
        };
      }

      if (exactSame) {
        // Exact duplicate: 1x1 pixel with delay
        return {
          unchanged: false,
          isFirst: false,
          rect: { x: 0, y: 0, w: 1, h: 1 },
          disposal: C.DISPOSAL_KEEP,
          transparentIndex,
          changedMask: null,
          exactSame: true,
          placeholderPixel: curIndexed[0]
        };
      }

      // Tile-level dirty detection
      const tilesX = Math.ceil(width / tileSize);
      const tilesY = Math.ceil(height / tileSize);
      let minTx = tilesX, minTy = tilesY, maxTx = -1, maxTy = -1;

      const changedMask = new Uint8Array(width * height);

      for (let ty = 0; ty < tilesY; ty++) {
        const y0 = ty * tileSize;
        const y1 = Math.min(height, y0 + tileSize);
        for (let tx = 0; tx < tilesX; tx++) {
          const x0 = tx * tileSize;
          const x1 = Math.min(width, x0 + tileSize);
          let dirty = false;
          for (let y = y0; y < y1 && !dirty; y++) {
            const rowOff = y * width;
            for (let x = x0; x < x1; x++) {
              const idx = rowOff + x;
              if (prevIndexed[idx] !== curIndexed[idx]) {
                dirty = true;
                break;
              }
            }
          }
          if (dirty) {
            for (let y = y0; y < y1; y++) {
              const rowOff = y * width;
              for (let x = x0; x < x1; x++) {
                const idx = rowOff + x;
                if (prevIndexed[idx] !== curIndexed[idx]) {
                  changedMask[idx] = 1;
                }
              }
            }
            if (tx < minTx) minTx = tx;
            if (ty < minTy) minTy = ty;
            if (tx > maxTx) maxTx = tx;
            if (ty > maxTy) maxTy = ty;
          }
        }
      }

      if (maxTx < minTx || maxTy < minTy) {
        return {
          unchanged: false,
          isFirst: false,
          rect: { x: 0, y: 0, w: 1, h: 1 },
          disposal: C.DISPOSAL_KEEP,
          transparentIndex,
          changedMask: null,
          exactSame: true,
          placeholderPixel: curIndexed[0]
        };
      }

      const rx = minTx * tileSize;
      const ry = minTy * tileSize;
      const rw = Math.min(width, (maxTx + 1) * tileSize) - rx;
      const rh = Math.min(height, (maxTy + 1) * tileSize) - ry;

      // Tighten rectangle to actual changed pixels within dirty tiles
      let tightX0 = rx + rw, tightY0 = ry + rh, tightX1 = rx, tightY1 = ry;
      for (let y = ry; y < ry + rh; y++) {
        const rowOff = y * width;
        for (let x = rx; x < rx + rw; x++) {
          if (changedMask[rowOff + x]) {
            if (x < tightX0) tightX0 = x;
            if (y < tightY0) tightY0 = y;
            if (x > tightX1) tightX1 = x;
            if (y > tightY1) tightY1 = y;
          }
        }
      }

      const finalRect = {
        x: tightX0,
        y: tightY0,
        w: Math.max(1, tightX1 - tightX0 + 1),
        h: Math.max(1, tightY1 - tightY0 + 1)
      };

      return {
        unchanged: false,
        isFirst: false,
        rect: finalRect,
        disposal: C.DISPOSAL_KEEP,
        transparentIndex,
        changedMask,
        exactSame: false
      };
    },

    /**
     * Build sparse pixel sub-buffer for a sub-rect using transparent index for unchanged pixels.
     */
    extractSubRectPixels(curIndexed, fullWidth, rect, changedMask, transparentIndex = C.GIF_TRANSPARENT_INDEX) {
      const { x: rx, y: ry, w: rw, h: rh } = rect;
      const out = new Uint8Array(rw * rh);
      let transparentCount = 0;
      for (let y = 0; y < rh; y++) {
        const srcRow = (ry + y) * fullWidth + rx;
        const dstRow = y * rw;
        for (let x = 0; x < rw; x++) {
          const srcIdx = srcRow + x;
          if (changedMask && !changedMask[srcIdx]) {
            out[dstRow + x] = transparentIndex;
            transparentCount++;
          } else {
            out[dstRow + x] = curIndexed[srcIdx];
          }
        }
      }
      return { pixels: out, transparentCount };
    },

    _isExactDuplicate(prev, cur) {
      if (prev.length !== cur.length) return false;
      for (let i = 0; i < cur.length; i++) {
        if (prev[i] !== cur[i]) return false;
      }
      return true;
    },

    /**
     * Seamless loop closure check: compares last frame vs first frame and suggests whether to keep disposal 2 or duplicate frame 0 at end.
     */
    checkLoopClosure(firstIndexed, lastIndexed) {
      if (!firstIndexed || !lastIndexed) return { seamless: true };
      let diff = 0;
      const n = firstIndexed.length;
      for (let i = 0; i < n; i++) {
        if (firstIndexed[i] !== lastIndexed[i]) diff++;
      }
      return {
        seamless: diff < n * 0.01,
        changedRatio: diff / n
      };
    }
  };

  scope.GifsLabDisposal = Disposal;
})(this);
