(function (root) {
  const isWorker = typeof importScripts === 'function';
  const scope = isWorker ? self : window;
  const Time = scope.GifsLabTime;
  const C = scope.GifsLabEngineConstants;

  const Timeline = {
    /**
     * Build frame schedule for trim range with exact original FPS.
     * No forced 60s limit; supports full video range.
     */
    buildSchedule({ videoDurationSec, fps, startSec, endSec, maxFrames = 2000 }) {
      const safeFps = Math.max(1, Number(fps) || C.DEFAULT_VIDEO_FPS);
      const s = Math.max(0, Number(startSec) || 0);
      const e = Math.min(videoDurationSec, Number(endSec) || videoDurationSec);
      const durationSec = Math.max(0, e - s);

      let frameCount = Math.max(1, Math.round(durationSec * safeFps));
      if (frameCount > maxFrames) frameCount = maxFrames;

      const delaysCS = Time.buildDelayTableCS(frameCount, safeFps);
      const frames = [];
      for (let i = 0; i < frameCount; i++) {
        const timeSec = s + (i / safeFps);
        frames.push({
          index: i,
          timeSec,
          timeMs: Math.round(timeSec * 1000),
          delayCS: delaysCS[i]
        });
      }

      return {
        startSec: s,
        endSec: e,
        durationSec,
        fps: safeFps,
        frameCount,
        frames,
        delaysCS
      };
    },

    /**
     * For variable fps or GIF source delays (editor), normalize delays.
     */
    normalizeDelays(delaysCS) {
      const out = new Int32Array(delaysCS.length);
      for (let i = 0; i < delaysCS.length; i++) {
        out[i] = Math.max(C.GIF_MIN_DELAY_CS, Math.round(Number(delaysCS[i]) || 4));
      }
      return out;
    },

    /**
     * Reverse / boomerang schedules.
     */
    applyPlaybackDirection(frameIndices, mode = 'normal') {
      if (mode === 'reverse') return frameIndices.slice().reverse();
      if (mode === 'boomerang') {
        const rev = frameIndices.slice(0, -1).reverse();
        return frameIndices.concat(rev);
      }
      return frameIndices.slice();
    }
  };

  scope.GifsLabTimeline = Timeline;
})(this);
