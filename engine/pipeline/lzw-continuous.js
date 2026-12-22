(function (root) {
  const isWorker = typeof importScripts === 'function';
  const scope = isWorker ? self : window;
  const C = scope.GifsLabEngineConstants;

  /**
   * Modern GIF89a LZW Encoder:
   * - Deferred Clear Code (freezes dictionary at 4096 instead of resetting mid-frame)
   * - Controlled Lossy LZW via palette similarity neighbor table
   * - Bit-accurate LSB-first GIF LZW stream with sub-blocks
   */
  class ContinuousLZW {
    constructor(options = {}) {
      this.minCodeSize = options.minCodeSize || 8;
      this.deferredClear = options.deferredClear !== false;
      this.lossy = !!options.lossy;
      this.neighborTable = options.neighborTable || null;
      this.reset();
    }

    reset() {
      const minCodeSize = this.minCodeSize;
      this.clearCode = 1 << minCodeSize;
      this.eoiCode = this.clearCode + 1;
      this.nextCode = this.eoiCode + 1;
      this.codeSize = minCodeSize + 1;
      // Dictionary key: (prefix << 8) | pixel -> code
      this.dict = new Map();
      // Initialize single-pixel entries? In GIF LZW, codes 0..clearCode-1 are implicit single bytes.
      // Dictionary stores multi-symbol sequences starting at eoiCode+1.
    }

    /**
     * Encode indexed pixel array into LZW sub-block data (without minCodeSize byte).
     * @param {Uint8Array} pixels
     * @returns {Uint8Array} Sub-blocks: [len, ...bytes, ..., 0x00]
     */
    encode(pixels, opts = {}) {
      const lossy = opts.lossy != null ? opts.lossy : this.lossy;
      const neighborTable = opts.neighborTable || this.neighborTable;
      const deferredClear = opts.deferredClear != null ? opts.deferredClear : this.deferredClear;

      this.reset();

      const outBytes = [];
      let bitBuffer = 0;
      let bitCount = 0;
      let codeSize = this.codeSize;
      const clearCode = this.clearCode;
      const eoiCode = this.eoiCode;
      const dict = this.dict;
      let nextCode = this.nextCode;

      function writeCode(code) {
        bitBuffer |= (code << bitCount);
        bitCount += codeSize;
        while (bitCount >= 8) {
          outBytes.push(bitBuffer & 0xFF);
          bitBuffer >>= 8;
          bitCount -= 8;
        }
      }

      writeCode(clearCode);

      const len = pixels.length;
      if (len === 0) {
        writeCode(eoiCode);
        if (bitCount > 0) outBytes.push(bitBuffer & 0xFF);
        return this._packSubBlocks(outBytes);
      }

      let prefix = pixels[0];

      for (let i = 1; i < len; i++) {
        const pixel = pixels[i];
        const key = (prefix << 8) | pixel;
        const existing = dict.get(key);

        if (existing !== undefined) {
          prefix = existing;
          continue;
        }

        // Controlled lossy neighbor matching: if exact missing, try neighbor pixel with same prefix
        if (lossy && neighborTable) {
          const nbrs = neighborTable[pixel];
          if (nbrs && nbrs.length) {
            let matched = false;
            for (let n = 0; n < nbrs.length; n++) {
              const nCode = dict.get((prefix << 8) | nbrs[n]);
              if (nCode !== undefined) {
                // Sequence ko extend karo (code emit NAHI karna, warna decoder desync hota hai)
                prefix = nCode;
                matched = true;
                break;
              }
            }
            if (matched) continue;
          }
        }

        // Emit prefix
        writeCode(prefix);

        if (nextCode < C.GIF_MAX_LZW_CODE) {
          dict.set(key, nextCode);
          nextCode++;
          if (nextCode > (1 << codeSize) && codeSize < 12) {
            codeSize++;
          }
        } else if (!deferredClear) {
          writeCode(clearCode);
          dict.clear();
          nextCode = eoiCode + 1;
          codeSize = this.minCodeSize + 1;
        }
        // If deferredClear and dict full: freeze dictionary, keep emitting 12-bit codes

        prefix = pixel;
      }

      // Emit final prefix
      writeCode(prefix);
      // Decoder last code ke baad bhi ek entry add karta hai
      if (nextCode >= (1 << codeSize) && codeSize < 12) codeSize++;
      writeCode(eoiCode);

      if (bitCount > 0) {
        outBytes.push(bitBuffer & 0xFF);
      }

      return this._packSubBlocks(outBytes);
    }

    _packSubBlocks(bytes) {
      const numBlocks = Math.ceil(bytes.length / 255);
      // +1 terminator 0x00
      const out = new Uint8Array(bytes.length + numBlocks + 1);
      let src = 0;
      let dst = 0;
      while (src < bytes.length) {
        const chunk = Math.min(255, bytes.length - src);
        out[dst++] = chunk;
        for (let i = 0; i < chunk; i++) {
          out[dst++] = bytes[src++];
        }
      }
      out[dst++] = 0x00;
      return out.subarray(0, dst);
    }
  }

  scope.GifsLabLZWContinuous = ContinuousLZW;
})(this);
