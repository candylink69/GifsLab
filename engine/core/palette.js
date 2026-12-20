(function (root) {
  const isWorker = typeof importScripts === 'function';
  const scope = isWorker ? self : window;
  const C = scope.GifsLabEngineConstants;
  const Color = scope.GifsLabColor;

  /**
   * Perceptual Palette Engine:
   * - OKLab / CIELAB sampling
   * - Weighted histogram + AQ (activity) weighting
   * - K-Means++ / Median Cut hybrid
   * - Zeng palette reordering for LZW compression
   * - Temporal lock (global palette across frames)
   */
  const Palette = {
    /**
     * Build global 255-color palette (index 255 reserved for transparency) from RGBA frame buffers.
     * @param {Array<Uint8ClampedArray>} frames RGBA buffers
     * @param {number} width
     * @param {number} height
     * @param {object} opts
     */
    buildGlobalPalette(frames, width, height, opts = {}) {
      const maxColors = Math.min(C.GIF_TRANSPARENT_INDEX, opts.maxColors || 255); // 0..254 usable, 255 transparent
      const pixelCount = width * height;

      // 1. Build weighted 5-bit RGB histogram + AQ activity map
      const HIST_BITS = 5;
      const HIST_SIZE = 1 << (HIST_BITS * 3); // 32768
      const histCount = new Float64Array(HIST_SIZE);
      const histR = new Float64Array(HIST_SIZE);
      const histG = new Float64Array(HIST_SIZE);
      const histB = new Float64Array(HIST_SIZE);

      const sampleStride = Math.max(1, Math.floor(pixelCount / 60000));

      for (let fi = 0; fi < frames.length; fi++) {
        const buf = frames[fi];
        if (!buf) continue;
        const frameWeight = fi === 0 ? 1.4 : 1.0;
        for (let p = 0; p < pixelCount; p += sampleStride) {
          const i = p * 4;
          const a = buf[i + 3];
          if (a < 128) continue;
          const r = buf[i], g = buf[i + 1], b = buf[i + 2];
          const r5 = r >> 3, g5 = g >> 3, b5 = b >> 3;
          const idx = (r5 << 10) | (g5 << 5) | b5;

          // AQ weight: higher for mid-tones, skin/highlight gradients, and local contrast
          let aq = 1.0;
          if (p + sampleStride < pixelCount) {
            const i2 = (p + sampleStride) * 4;
            const dr = Math.abs(r - buf[i2]);
            const dg = Math.abs(g - buf[i2 + 1]);
            const db = Math.abs(b - buf[i2 + 2]);
            const diff = dr + dg + db;
            if (diff > 12 && diff < 180) aq = C.PALETTE_AQ_WEIGHT;
          }
          const w = frameWeight * aq;
          histCount[idx] += w;
          histR[idx] += r * w;
          histG[idx] += g * w;
          histB[idx] += b * w;
        }
      }

      // Collect populated bins
      const bins = [];
      for (let i = 0; i < HIST_SIZE; i++) {
        if (histCount[i] > 0) {
          bins.push({
            r: histR[i] / histCount[i],
            g: histG[i] / histCount[i],
            b: histB[i] / histCount[i],
            w: histCount[i]
          });
        }
      }

      if (!bins.length) {
        return Palette._fallbackBlackPalette(maxColors);
      }

      // Sort by weight desc, keep top candidates for K-Means++
      bins.sort((a, b) => b.w - a.w);
      const candidates = bins.slice(0, Math.min(bins.length, Math.max(maxColors * 8, 1024)));

      // 2. K-Means++ initialization in OKLab space
      const centers = Palette._kmeansPlusPlus(candidates, maxColors);

      // 3. K-Means refinement in OKLab space
      const refined = Palette._kmeansRefine(candidates, centers, opts.iterations || C.PALETTE_KMEANS_ITERATIONS);

      // Convert centers back to RGB, clamp
      let palette = refined.map(c => ({
        r: Math.max(0, Math.min(255, Math.round(c.r))),
        g: Math.max(0, Math.min(255, Math.round(c.g))),
        b: Math.max(0, Math.min(255, Math.round(c.b))),
        L: c.L, A: c.A, B: c.B
      }));

      // Pad if fewer than maxColors
      while (palette.length < maxColors) {
        palette.push({ r: 0, g: 0, b: 0, L: 0, A: 0, B: 0 });
      }

      // 4. Zeng palette reordering for better LZW compression (similar colors adjacent)
      palette = Palette.zengReorder(palette);

      // 5. Reserve index 255 as transparent; palette entries map to 0..254
      const rgbFlat = new Uint8Array(256 * 3);
      const oklabFlat = new Float32Array(256 * 3);
      for (let i = 0; i < palette.length; i++) {
        rgbFlat[i * 3] = palette[i].r;
        rgbFlat[i * 3 + 1] = palette[i].g;
        rgbFlat[i * 3 + 2] = palette[i].b;
        oklabFlat[i * 3] = palette[i].L;
        oklabFlat[i * 3 + 1] = palette[i].A;
        oklabFlat[i * 3 + 2] = palette[i].B;
      }
      // Transparent index 255 color filler (never displayed if transparent flag set)
      rgbFlat[255 * 3] = 0;
      rgbFlat[255 * 3 + 1] = 255;
      rgbFlat[255 * 3 + 2] = 0;
      oklabFlat[255 * 3] = 0;
      oklabFlat[255 * 3 + 1] = 0;
      oklabFlat[255 * 3 + 2] = 0;

      return {
        size: 255,
        transparentIndex: 255,
        rgb: rgbFlat,
        oklab: oklabFlat,
        entries: palette
      };
    },

    _fallbackBlackPalette(maxColors) {
      const rgb = new Uint8Array(256 * 3);
      const oklab = new Float32Array(256 * 3);
      return { size: maxColors, transparentIndex: 255, rgb, oklab, entries: [] };
    },

    _kmeansPlusPlus(points, k) {
      const n = points.length;
      const kActual = Math.min(k, n);
      const labPoints = points.map(p => {
        const lab = Color.rgbToOklab(p.r, p.g, p.b);
        return { r: p.r, g: p.g, b: p.b, w: p.w, L: lab[0], A: lab[1], B: lab[2] };
      });

      const centers = [];
      // Pick highest weight point first
      centers.push({ ...labPoints[0] });

      const dist2 = new Float64Array(n);
      for (let i = 0; i < n; i++) {
        dist2[i] = Palette._dist2Lab(labPoints[i], centers[0]);
      }

      for (let c = 1; c < kActual; c++) {
        let sum = 0;
        for (let i = 0; i < n; i++) sum += dist2[i] * labPoints[i].w;
        if (sum <= 0) break;
        let r = Math.random() * sum;
        let chosen = 0;
        for (let i = 0; i < n; i++) {
          r -= dist2[i] * labPoints[i].w;
          if (r <= 0) { chosen = i; break; }
        }
        const nextCenter = { ...labPoints[chosen] };
        centers.push(nextCenter);
        for (let i = 0; i < n; i++) {
          const d = Palette._dist2Lab(labPoints[i], nextCenter);
          if (d < dist2[i]) dist2[i] = d;
        }
      }
      return centers;
    },

    _dist2Lab(a, b) {
      const dL = a.L - b.L;
      const dA = a.A - b.A;
      const dB = a.B - b.B;
      return dL * dL + dA * dA + dB * dB;
    },

    _kmeansRefine(points, initCenters, iterations) {
      const k = initCenters.length;
      const centers = initCenters.map(c => ({ L: c.L, A: c.A, B: c.B, r: c.r, g: c.g, b: c.b }));
      const n = points.length;
      const assignments = new Int32Array(n);

      for (let iter = 0; iter < iterations; iter++) {
        // Assign
        const sumL = new Float64Array(k);
        const sumA = new Float64Array(k);
        const sumB = new Float64Array(k);
        const sumR = new Float64Array(k);
        const sumG = new Float64Array(k);
        const sumBl = new Float64Array(k);
        const sumW = new Float64Array(k);

        for (let i = 0; i < n; i++) {
          const p = points[i];
          let best = 0;
          let bestD = Infinity;
          for (let c = 0; c < k; c++) {
            const d = Palette._dist2Lab(p, centers[c]);
            if (d < bestD) { bestD = d; best = c; }
          }
          assignments[i] = best;
          const w = p.w;
          sumL[best] += p.L * w;
          sumA[best] += p.A * w;
          sumB[best] += p.B * w;
          sumR[best] += p.r * w;
          sumG[best] += p.g * w;
          sumBl[best] += p.b * w;
          sumW[best] += w;
        }

        // Update centers
        for (let c = 0; c < k; c++) {
          if (sumW[c] > 0) {
            centers[c].L = sumL[c] / sumW[c];
            centers[c].A = sumA[c] / sumW[c];
            centers[c].B = sumB[c] / sumW[c];
            centers[c].r = sumR[c] / sumW[c];
            centers[c].g = sumG[c] / sumW[c];
            centers[c].b = sumBl[c] / sumW[c];
          }
        }
      }

      // Ensure actual RGB matches OKLab centers
      return centers.map(c => {
        const rgb = Color.oklabToRgb(c.L, c.A, c.B);
        return { L: c.L, A: c.A, B: c.B, r: rgb[0], g: rgb[1], b: rgb[2] };
      });
    },

    /**
     * Zeng palette reordering: sort by luminance then chroma/hue proximity for LZW locality.
     */
    zengReorder(palette) {
      const arr = palette.slice();
      arr.sort((a, b) => {
        const lDiff = (a.L || 0) - (b.L || 0);
        if (Math.abs(lDiff) > 0.08) return lDiff;
        const aHue = Math.atan2(a.B || 0, a.A || 0);
        const bHue = Math.atan2(b.B || 0, b.A || 0);
        return aHue - bHue;
      });
      return arr;
    },

    /**
     * Build precomputed similarity neighbor lists per palette entry for controlled lossy LZW.
     */
    buildNeighborTable(paletteObj, maxNeighbors = 3, maxDeltaE = 0.06) {
      const size = 255;
      const neighbors = new Array(size);
      for (let i = 0; i < size; i++) {
        const r = paletteObj.rgb[i * 3];
        const g = paletteObj.rgb[i * 3 + 1];
        const b = paletteObj.rgb[i * 3 + 2];
        const lab = Color.rgbToOklab(r, g, b);
        const list = [];
        for (let j = 0; j < size; j++) {
          if (i === j) continue;
          const jr = paletteObj.rgb[j * 3];
          const jg = paletteObj.rgb[j * 3 + 1];
          const jb = paletteObj.rgb[j * 3 + 2];
          const jlab = Color.rgbToOklab(jr, jg, jb);
          const dL = lab[0] - jlab[0];
          const da = lab[1] - jlab[1];
          const db = lab[2] - jlab[2];
          const dist = Math.sqrt(dL * dL + da * da + db * db);
          if (dist <= maxDeltaE) {
            list.push({ index: j, dist });
          }
        }
        list.sort((a, b2) => a.dist - b2.dist);
        neighbors[i] = list.slice(0, maxNeighbors).map(x => x.index);
      }
      return neighbors;
    },

    /**
     * Build fast 5-bit RGB lookup cache for nearest palette index.
     */
    createLookupCache(paletteObj) {
      const CACHE_BITS = 5;
      const CACHE_SIZE = 1 << (CACHE_BITS * 3); // 32768
      const cache = new Int16Array(CACHE_SIZE);
      cache.fill(-1);
      const pr = paletteObj.rgb;
      const size = paletteObj.size || 255;

      return function lookup(r, g, b) {
        const r5 = r >> 3, g5 = g >> 3, b5 = b >> 3;
        const key = (r5 << 10) | (g5 << 5) | b5;
        const cached = cache[key];
        if (cached >= 0) return cached;

        // Refine within that 5-bit bin by nearest OKLab/RGB weighted distance
        const baseR = (r5 << 3) + 4;
        const baseG = (g5 << 3) + 4;
        const baseB = (b5 << 3) + 4;
        const labTarget = Color.rgbToOklab(r, g, b);

        let bestIdx = 0;
        let bestDist = Infinity;
        for (let i = 0; i < size; i++) {
          const pr_i = pr[i * 3];
          const pg_i = pr[i * 3 + 1];
          const pb_i = pr[i * 3 + 2];
          const dr = pr_i - baseR;
          const dg = pg_i - baseG;
          const db = pb_i - baseB;
          const rough = 2 * dr * dr + 4 * dg * dg + 3 * db * db;
          if (rough < bestDist) {
            bestDist = rough;
            bestIdx = i;
          }
        }
        // Exact verify around best
        let exactBest = bestIdx;
        let exactBestD = Infinity;
        for (let i = 0; i < size; i++) {
          const dr = pr[i * 3] - r;
          const dg = pr[i * 3 + 1] - g;
          const db = pr[i * 3 + 2] - b;
          const d = 2 * dr * dr + 4 * dg * dg + 3 * db * db;
          if (d < exactBestD) {
            exactBestD = d;
            exactBest = i;
          }
        }
        cache[key] = exactBest;
        return exactBest;
      };
    }
  };

  scope.GifsLabPalette = Palette;
})(this);
