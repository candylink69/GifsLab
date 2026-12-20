(function (root) {
  const isWorker = typeof importScripts === 'function';
  const scope = isWorker ? self : window;

  const Time = {
    fmtTime(sec) {
      if (sec == null || isNaN(sec) || sec < 0) return '00:00';
      const s = Math.floor(sec);
      const m = Math.floor(s / 60);
      const rem = s % 60;
      return String(m).padStart(2, '0') + ':' + String(rem).padStart(2, '0');
    },

    fmtTimePrecise(sec, msDigits = 3) {
      if (sec == null || isNaN(sec) || sec < 0) return '00:00.000';
      const totalMs = Math.round(sec * 1000);
      const m = Math.floor(totalMs / 60000);
      const s = Math.floor((totalMs % 60000) / 1000);
      const ms = totalMs % 1000;
      return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(ms).padStart(msDigits, '0')}`;
    },

    /**
     * Centisecond error diffusion (Bresenham) for GIF89a 10ms resolution.
     * 24fps -> 41.6667ms -> [4,4,5,4,4,5...] cs, average exactly 4.16667cs.
     */
    buildDelayTableCS(frameCount, fps) {
      const safeFps = Math.max(1, Number(fps) || 24);
      const exactMs = 1000 / safeFps;
      const delaysCS = new Array(frameCount);
      let accMs = 0;
      let prevCS = 0;
      for (let i = 0; i < frameCount; i++) {
        accMs += exactMs;
        let targetCS = Math.round(accMs / 10);
        let cs = Math.max(2, targetCS - prevCS);
        // Keep cumulative sum accurate while ensuring >= 2cs (GIF browser min)
        prevCS += cs;
        delaysCS[i] = cs;
      }
      return delaysCS;
    },

    timestampSecToMs(sec) {
      return Math.max(0, Math.round((Number(sec) || 0) * 1000));
    },

    frameIndexToTimeSec(index, fps, startOffsetSec = 0) {
      return startOffsetSec + (index / Math.max(1, Number(fps) || 24));
    },

    timeSecToFrameIndex(sec, fps, startOffsetSec = 0) {
      return Math.max(0, Math.round((sec - startOffsetSec) * (Number(fps) || 24)));
    },

    clamp(v, a, b) {
      return Math.max(a, Math.min(b, v));
    }
  };

  scope.GifsLabTime = Time;
})(this);
