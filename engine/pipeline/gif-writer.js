(function (root) {
  const isWorker = typeof importScripts === 'function';
  const scope = isWorker ? self : window;
  const C = scope.GifsLabEngineConstants;
  const ContinuousLZW = scope.GifsLabLZWContinuous;

  /**
   * GIF89a Muxer:
   * - Header + Logical Screen Descriptor + Global Color Table (256 entries)
   * - NETSCAPE2.0 infinite loop extension (loop=0)
   * - Per-frame Graphic Control Extension (disposal, centisecond delay, transparent index)
   * - Sub-rectangle Image Descriptor
   * - Deferred / Lossy Continuous LZW
   * - GCT/LCT optimization (global palette default)
   */
  class GifWriter {
    constructor(options = {}) {
      this.width = Math.max(1, Math.round(options.width || 320));
      this.height = Math.max(1, Math.round(options.height || 180));
      this.paletteRgb = options.paletteRgb || new Uint8Array(256 * 3);
      this.loop = options.loop != null ? options.loop : C.GIF_LOOP_INFINITE;
      this.transparentIndex = options.transparentIndex != null ? options.transparentIndex : C.GIF_TRANSPARENT_INDEX;
      this.neighborTable = options.neighborTable || null;
      this.lossy = !!options.lossy;
      this.deferredClear = options.deferredClear !== false;
      this.chunks = [];
      this.frameCount = 0;

      this._writeHeader();
    }

    _writeHeader() {
      // Header "GIF89a"
      this.chunks.push(new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39, 0x61]));

      // Logical Screen Descriptor
      const lsd = new Uint8Array(7);
      lsd[0] = this.width & 0xFF;
      lsd[1] = (this.width >> 8) & 0xFF;
      lsd[2] = this.height & 0xFF;
      lsd[3] = (this.height >> 8) & 0xFF;
      // Packed: GCT flag=1, color res=7 (8 bits), sort=0, GCT size=7 (256 colors)
      lsd[4] = 0xF7;
      lsd[5] = 0; // background color index
      lsd[6] = 0; // pixel aspect ratio
      this.chunks.push(lsd);

      // Global Color Table (256 * 3)
      const gct = new Uint8Array(256 * 3);
      gct.set(this.paletteRgb.subarray(0, Math.min(this.paletteRgb.length, 768)));
      this.chunks.push(gct);

      // NETSCAPE2.0 Application Extension (loop)
      const loop = this.loop & 0xFFFF;
      const netscape = new Uint8Array([
        0x21, 0xFF, 0x0B,
        0x4E, 0x45, 0x54, 0x53, 0x43, 0x41, 0x50, 0x45, 0x32, 0x2E, 0x30,
        0x03, 0x01,
        loop & 0xFF, (loop >> 8) & 0xFF,
        0x00
      ]);
      this.chunks.push(netscape);
    }

    /**
     * Add a frame.
     * @param {object} frame {
     *   pixels: Uint8Array (indexed, size = rect.w * rect.h),
     *   rect: { x, y, w, h },
     *   delayCS: number,
     *   disposal: number (0..3),
     *   transparent: boolean,
     *   transparentIndex: number
     * }
     */
    addFrame(frame) {
      const rect = frame.rect || { x: 0, y: 0, w: this.width, h: this.height };
      const delayCS = Math.max(C.GIF_MIN_DELAY_CS, Math.round(frame.delayCS || 4));
      const disposal = frame.disposal != null ? frame.disposal : C.DISPOSAL_KEEP;
      const hasTransparency = frame.transparent !== false;
      const transIdx = frame.transparentIndex != null ? frame.transparentIndex : this.transparentIndex;

      // Graphic Control Extension
      const gce = new Uint8Array(8);
      gce[0] = 0x21;
      gce[1] = 0xF9;
      gce[2] = 0x04;
      gce[3] = ((disposal & 0x07) << 2) | (hasTransparency ? 0x01 : 0x00);
      gce[4] = delayCS & 0xFF;
      gce[5] = (delayCS >> 8) & 0xFF;
      gce[6] = hasTransparency ? transIdx : 0;
      gce[7] = 0x00;
      this.chunks.push(gce);

      // Image Descriptor
      const desc = new Uint8Array(10);
      desc[0] = 0x2C;
      desc[1] = rect.x & 0xFF;
      desc[2] = (rect.x >> 8) & 0xFF;
      desc[3] = rect.y & 0xFF;
      desc[4] = (rect.y >> 8) & 0xFF;
      desc[5] = rect.w & 0xFF;
      desc[6] = (rect.w >> 8) & 0xFF;
      desc[7] = rect.h & 0xFF;
      desc[8] = (rect.h >> 8) & 0xFF;
      desc[9] = 0x00; // no LCT, not interlaced
      this.chunks.push(desc);

      // LZW data
      const minCodeSize = 8;
      this.chunks.push(new Uint8Array([minCodeSize]));

      const lzw = new ContinuousLZW({
        minCodeSize,
        deferredClear: this.deferredClear,
        lossy: this.lossy,
        neighborTable: this.neighborTable
      });
      const lzwBlocks = lzw.encode(frame.pixels, {
        lossy: this.lossy,
        neighborTable: this.neighborTable,
        deferredClear: this.deferredClear
      });
      this.chunks.push(lzwBlocks);
      this.frameCount++;
    }

    /**
     * Finalize GIF89a blob.
     */
    finalize() {
      // Trailer
      this.chunks.push(new Uint8Array([0x3B]));
      const total = this.chunks.reduce((acc, c) => acc + c.length, 0);
      const out = new Uint8Array(total);
      let offset = 0;
      for (const c of this.chunks) {
        out.set(c, offset);
        offset += c.length;
      }
      return new Blob([out], { type: 'image/gif' });
    }
  }

  scope.GifsLabGifWriter = GifWriter;
})(this);
