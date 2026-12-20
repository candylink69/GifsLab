(function (root) {
  const isWorker = typeof importScripts === 'function';
  const scope = isWorker ? self : window;
  const C = scope.GifsLabEngineConstants;
  const Palette = scope.GifsLabPalette;

  /**
   * Temporal-Stable Dithering Engine:
   * - Anchored Sierra Lite (error diffusion, deterministic)
   * - Blue Noise / Bayer ordered hybrid (temporal stability)
   * - Operates on RGBA frame + global palette, outputs indexed Uint8Array
   */
  const Dither = {
    blueNoiseMatrix: null,

    _ensureBlueNoise() {
      if (this.blueNoiseMatrix) return this.blueNoiseMatrix;
      const size = C.BLUE_NOISE_SIZE;
      const mat = new Float32Array(size * size);
      // Deterministic hash-based blue-noise-like void approximation (interleaved gradient noise)
      // Produces temporally stable dither without per-frame randomness.
      for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
          // Interleaved gradient noise + Bayer-like permutation
          const bayer4 = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5][
            ((x & 3) + (y & 3) * 4)
          ];
          const ign = (52.9829189 * ((0.06711056 * x + 0.00583715 * y) % 1)) % 1;
          const bayerNorm = (bayer4 + 0.5) / 16;
          // Combine for smooth ordered noise in [-0.5, 0.5]
          const v = ((ign * 0.65 + bayerNorm * 0.35) - 0.5);
          mat[y * size + x] = v;
        }
      }
      this.blueNoiseMatrix = mat;
      return mat;
    },

    /**
     * Apply anchored dithering to a single frame region.
     * @param {Uint8ClampedArray} rgba Source frame RGBA
     * @param {number} width
     * @param {number} height
     * @param {object} paletteObj From Palette.buildGlobalPalette
     * @param {function} lookup Nearest palette index lookup
     * @param {object} opts { mode, strength, anchoredMask?: Uint8Array (1=dirty, 0=static) }
     * @returns {Uint8Array} indexed pixels
     */
    applyFrame(rgba, width, height, paletteObj, lookup, opts = {}) {
      const mode = opts.mode || 'anchored_hybrid';
      const strength = opts.strength != null ? opts.strength : C.DITHER_STRENGTH_DEFAULT;
      const anchoredMask = opts.anchoredMask || null;

      if (mode === 'none' || strength <= 0) {
        return this._mapDirect(rgba, width, height, lookup);
      }
      if (mode === 'blue_noise' || mode === 'anchored_hybrid') {
        // Use Sierra Lite for anchored_hybrid if requested, else blue noise ordered
        if (mode === 'anchored_hybrid') {
          return this._sierraLiteAnchored(rgba, width, height, paletteObj, lookup, strength, anchoredMask);
        }
        return this._blueNoiseOrdered(rgba, width, height, lookup, strength, anchoredMask);
      }
      if (mode === 'sierra_lite') {
        return this._sierraLiteAnchored(rgba, width, height, paletteObj, lookup, strength, anchoredMask);
      }
      return this._mapDirect(rgba, width, height, lookup);
    },

    _mapDirect(rgba, width, height, lookup) {
      const out = new Uint8Array(width * height);
      for (let i = 0, p = 0; i < out.length; i++, p += 4) {
        out[i] = lookup(rgba[p], rgba[p + 1], rgba[p + 2]);
      }
      return out;
    },

    _blueNoiseOrdered(rgba, width, height, lookup, strength, anchoredMask) {
      const out = new Uint8Array(width * height);
      const noise = this._ensureBlueNoise();
      const N = C.BLUE_NOISE_SIZE;
      const amp = 26 * strength;

      for (let y = 0; y < height; y++) {
        const ny = (y & (N - 1)) * N;
        for (let x = 0; x < width; x++) {
          const idx = y * width + x;
          if (anchoredMask && !anchoredMask[idx]) {
            // Static pixel: no dither perturbation to preserve frame-to-frame stability
            const p = idx * 4;
            out[idx] = lookup(rgba[p], rgba[p + 1], rgba[p + 2]);
            continue;
          }
          const n = noise[ny + (x & (N - 1))] * amp;
          const p = idx * 4;
          const r = Math.max(0, Math.min(255, rgba[p] + n));
          const g = Math.max(0, Math.min(255, rgba[p + 1] + n));
          const b = Math.max(0, Math.min(255, rgba[p + 2] + n));
          out[idx] = lookup(r, g, b);
        }
      }
      return out;
    },

    _sierraLiteAnchored(rgba, width, height, paletteObj, lookup, strength, anchoredMask) {
      const out = new Uint8Array(width * height);
      // Working float buffer only if needed; use Int16Array deltas per row
      const pr = paletteObj.rgb;
      const cur = new Float32Array((width + 2) * 3);
      const next = new Float32Array((width + 2) * 3);
      // Sierra Lite kernel:
      //       X   1/2
      // 1/4  1/4
      const wR = strength * 0.5;
      const wBL = strength * 0.25;
      const wB = strength * 0.25;

      for (let y = 0; y < height; y++) {
        next.fill(0);
        for (let x = 0; x < width; x++) {
          const idx = y * width + x;
          const p = idx * 4;
          const ci = (x + 1) * 3;
          const anchored = !!(anchoredMask && !anchoredMask[idx]);

          let r = rgba[p] + cur[ci];
          let g = rgba[p + 1] + cur[ci + 1];
          let b = rgba[p + 2] + cur[ci + 2];

          if (anchored) {
            // Reset diffused error on static pixel
            r = rgba[p];
            g = rgba[p + 1];
            b = rgba[p + 2];
          }

          const rc = Math.max(0, Math.min(255, Math.round(r)));
          const gc = Math.max(0, Math.min(255, Math.round(g)));
          const bc = Math.max(0, Math.min(255, Math.round(b)));
          const best = lookup(rc, gc, bc);
          out[idx] = best;

          if (!anchored) {
            const er = r - pr[best * 3];
            const eg = g - pr[best * 3 + 1];
            const eb = b - pr[best * 3 + 2];
            // Distribute error
            cur[ci + 3] += er * wR;
            cur[ci + 4] += eg * wR;
            cur[ci + 5] += eb * wR;
            next[ci - 3] += er * wBL;
            next[ci - 2] += eg * wBL;
            next[ci - 1] += eb * wBL;
            next[ci] += er * wB;
            next[ci + 1] += eg * wB;
            next[ci + 2] += eb * wB;
          }
        }
        cur.set(next);
      }
      return out;
    }
  };

  scope.GifsLabDither = Dither;
})(this);
