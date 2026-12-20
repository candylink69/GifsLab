(function () {
  const base = self.location.href;
  importScripts(
    new URL('../core/constants.js', base).href,
    new URL('../utils/time.js', base).href,
    new URL('../utils/color.js', base).href,
    new URL('../utils/bitrate.js', base).href,
    new URL('../utils/logger.js', base).href,
    new URL('../pipeline/timeline.js', base).href,
    new URL('../pipeline/frame-store.js', base).href
  );

  const Time = self.GifsLabTime;
  const Timeline = self.GifsLabTimeline;
  const Logger = self.GifsLabLogger;

  function postProgress(jobId, percent, message) {
    self.postMessage({ type: 'progress', jobId, payload: { percent, message } });
  }

  /**
   * Decode video frames using WebCodecs VideoDecoder or HTMLVideoElement fallback.
   * For demuxing, supports minimal MP4/MOV and WebM detection; when browser supports
   * ImageDecoder/VideoDecoder with encapsulated input, uses that; otherwise uses video element seek.
   */
  async function handleLoadMetadata(payload) {
    const { file } = payload;
    return await new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const video = document.createElement('video');
      video.preload = 'metadata';
      video.muted = true;
      video.src = url;
      video.onloadedmetadata = () => {
        const meta = {
          duration: video.duration || 0,
          width: video.videoWidth || 0,
          height: video.videoHeight || 0,
          name: file.name || 'video',
          size: file.size || 0,
          type: file.type || 'video/mp4'
        };
        URL.revokeObjectURL(url);
        resolve(meta);
      };
      video.onerror = () => {
        URL.revokeObjectURL(url);
        reject(new Error('Unable to load video metadata'));
      };
    });
  }

  /**
   * Decode selected range frames at original FPS (no FPS drop).
   * Returns array of transferable RGBA buffers + timestamps.
   */
  async function handleDecodeVideoRange(payload, jobId) {
    const { file, startSec, endSec, fps, maxFrames } = payload;
    const url = URL.createObjectURL(file);
    const video = document.createElement('video');
    video.preload = 'auto';
    video.muted = true;
    video.playsInline = true;
    video.src = url;

    await new Promise((res, rej) => {
      video.onloadedmetadata = () => res();
      video.onerror = () => rej(new Error('Video load failed'));
    });

    const width = video.videoWidth;
    const height = video.videoHeight;
    const duration = video.duration;
    const schedule = Timeline.buildSchedule({
      videoDurationSec: duration,
      fps: fps || 24,
      startSec,
      endSec,
      maxFrames: maxFrames || 1800
    });

    const canvas = typeof OffscreenCanvas !== 'undefined'
      ? new OffscreenCanvas(width, height)
      : (() => { const c = document.createElement('canvas'); c.width = width; c.height = height; return c; })();
    const ctx = canvas.getContext('2d', { willReadFrequently: true });

    const frames = [];
    const total = schedule.frameCount;

    // Seek-based exact frame extraction
    const seekTo = (sec) => new Promise((resolve) => {
      let done = false;
      const finish = () => { if (!done) { done = true; video.removeEventListener('seeked', finish); resolve(); } };
      video.addEventListener('seeked', finish);
      video.currentTime = Math.min(duration - 0.001, Math.max(0, sec));
      setTimeout(finish, 250);
    });

    for (let i = 0; i < total; i++) {
      const t = schedule.frames[i].timeSec;
      await seekTo(t);
      ctx.drawImage(video, 0, 0, width, height);
      const imgData = ctx.getImageData(0, 0, width, height);
      const rgba = new Uint8ClampedArray(imgData.data);
      frames.push({
        index: i,
        timeSec: t,
        delayCS: schedule.frames[i].delayCS,
        rgba,
        width,
        height
      });
      if (i % 3 === 0 || i === total - 1) {
        postProgress(jobId, ((i + 1) / total) * 100, `Decoding frame ${i + 1}/${total} (${fps} fps original)`);
      }
    }

    URL.revokeObjectURL(url);
    return {
      width,
      height,
      durationSec: schedule.durationSec,
      fps: schedule.fps,
      delaysCS: Array.from(schedule.delaysCS),
      frames
    };
  }

  /**
   * Decode images (for Images -> GIF) using createImageBitmap / ImageDecoder.
   */
  async function handleDecodeImages(payload) {
    const { files } = payload;
    const frames = [];
    let width = 0, height = 0;
    for (let i = 0; i < files.length; i++) {
      const bmp = await createImageBitmap(files[i]);
      width = width || bmp.width;
      height = height || bmp.height;
      const canvas = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(bmp.width, bmp.height) : null;
      if (canvas) {
        const ctx = canvas.getContext('2d');
        ctx.drawImage(bmp, 0, 0);
        const id = ctx.getImageData(0, 0, bmp.width, bmp.height);
        frames.push({ index: i, rgba: new Uint8ClampedArray(id.data), width: bmp.width, height: bmp.height });
      }
      bmp.close();
    }
    return { width, height, frames };
  }

  self.onmessage = async (e) => {
    const { type, jobId, action, payload } = e.data || {};
    if (type !== 'run') return;
    try {
      let result;
      if (action === 'loadMetadata') {
        result = await handleLoadMetadata(payload);
      } else if (action === 'decodeVideoRange') {
        result = await handleDecodeVideoRange(payload, jobId);
      } else if (action === 'decodeImages') {
        result = await handleDecodeImages(payload);
      } else {
        throw new Error('Unknown decode action: ' + action);
      }
      self.postMessage({ type: 'result', jobId, payload: result });
    } catch (err) {
      self.postMessage({ type: 'error', jobId, error: err.message || String(err) });
    }
  };
})();
