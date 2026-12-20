(function (root) {
  const isWorker = typeof importScripts === 'function';
  const scope = isWorker ? self : window;

  const Bitrate = {
    /**
     * Estimate GIF size in bytes given dimensions, fps, duration, palette/delta/lossy factors.
     */
    estimateGifBytes({ width, height, fps, durationSec, deltaFactor = 0.25, lzwFactor = 1.7, lossyFactor = 0.78 }) {
      const pixels = Math.max(1, width * height);
      const frames = Math.max(1, Math.round(durationSec * fps));
      // Base pixel index byte rate before LZW; LZW typically compresses indexed data ~1.7x-2.2x
      const baseBytesPerFrame = pixels * 0.55;
      const deltaTotal = baseBytesPerFrame * (1 + (frames - 1) * deltaFactor);
      const lzwCompressed = deltaTotal / lzwFactor;
      return Math.max(1024, Math.round(lzwCompressed * lossyFactor + 1024));
    },

    /**
     * Estimate target size (bytes) to quality parameters without touching original resolution unless user opts in.
     */
    recommendScaleForTarget({ width, height, targetBytes, durationSec, fps }) {
      const cur = Bitrate.estimateGifBytes({ width, height, fps, durationSec });
      if (!targetBytes || cur <= targetBytes) return { scale: 1.0, lossy: 0.9, dither: 0.85 };
      const ratio = Math.sqrt(targetBytes / cur);
      const scale = Math.max(0.35, Math.min(1.0, ratio));
      const lossy = ratio < 0.6 ? 1.35 : 1.0;
      const dither = ratio < 0.5 ? 0.55 : 0.85;
      return { scale, lossy, dither };
    },

    formatBytes(b) {
      if (b == null || isNaN(b)) return '—';
      if (b >= 1048576) return (b / 1048576).toFixed(2) + ' MB';
      if (b >= 1024) return (b / 1024).toFixed(0) + ' KB';
      return Math.round(b) + ' B';
    }
  };

  scope.GifsLabBitrate = Bitrate;
})(this);
