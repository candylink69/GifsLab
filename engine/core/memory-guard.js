(function (root) {
  const isWorker = typeof importScripts === 'function';
  const scope = isWorker ? self : window;
  const C = scope.GifsLabEngineConstants;

  class MemoryGuard {
    constructor(maxPixels = C.MAX_PIXEL_BUDGET) {
      this.maxPixels = maxPixels;
      this.usedPixels = 0;
      this.scratchPool = [];
      this.activeBitmaps = new Set();
    }

    reservePixels(pixels) {
      if (this.usedPixels + pixels > this.maxPixels) {
        throw new Error(`Memory guard exceeded: ${this.usedPixels + pixels}px > ${this.maxPixels}px. Try shorter clip or smaller target.`);
      }
      this.usedPixels += pixels;
      return pixels;
    }

    releasePixels(pixels) {
      this.usedPixels = Math.max(0, this.usedPixels - (pixels || 0));
    }

    reset() {
      this.usedPixels = 0;
      this.cleanupBitmaps();
    }

    acquireScratchCanvas(width, height) {
      let canvas = this.scratchPool.find(c => c.width === width && c.height === height);
      if (!canvas) {
        if (typeof OffscreenCanvas !== 'undefined') {
          canvas = new OffscreenCanvas(width, height);
        } else {
          canvas = document.createElement('canvas');
          canvas.width = width;
          canvas.height = height;
        }
        if (this.scratchPool.length < C.SCRATCH_CANVAS_POOL_SIZE) {
          this.scratchPool.push(canvas);
        }
      }
      return canvas;
    }

    trackBitmap(bitmap) {
      if (bitmap) this.activeBitmaps.add(bitmap);
    }

    releaseBitmap(bitmap) {
      if (bitmap && typeof bitmap.close === 'function') {
        try { bitmap.close(); } catch (e) {}
      }
      this.activeBitmaps.delete(bitmap);
    }

    cleanupBitmaps() {
      for (const b of Array.from(this.activeBitmaps)) {
        this.releaseBitmap(b);
      }
      this.activeBitmaps.clear();
    }
  }

  scope.GifsLabMemoryGuard = MemoryGuard;
  scope.GifsLabMemoryGuardInstance = new MemoryGuard();
})(this);
