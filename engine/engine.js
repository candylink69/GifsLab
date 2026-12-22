(function (root) {
  const C = root.GifsLabEngineConstants;
  const Codec = root.GifsLabCodec;
  const Disposal = root.GifsLabDisposal;
  const Scheduler = root.GifsLabScheduler;
  const MemoryGuard = root.GifsLabMemoryGuardInstance;
  const Timeline = root.GifsLabTimeline;
  const GifDecoder = root.GifsLabGifDecoder;
  const VideoMuxer = root.GifsLabVideoMuxer;
  const FrameStore = root.GifsLabFrameStore;
  const Time = root.GifsLabTime;
  const Bitrate = root.GifsLabBitrate;
  const Logger = root.GifsLabLogger;
  const CancellationToken = root.GifsLabCancellationToken;

  function resolveWorkerUrl(relPath) {
    try {
      const scripts = Array.from(document.scripts || []);
      const engineScript = scripts.find(s => s.src && s.src.includes('engine/engine.js'));
      if (engineScript) {
        const base = engineScript.src.slice(0, engineScript.src.lastIndexOf('/'));
        return new URL(relPath, base + '/').href;
      }
    } catch (e) {}
    return relPath;
  }

  function probeVideoFps(video) {
    return new Promise((resolve) => {
      if (!video || typeof video.requestVideoFrameCallback !== 'function') {
        return resolve(24);
      }

      let resolved = false;
      let frames = 0;
      let first = null;

      const finish = (fps) => {
        if (resolved) return;
        resolved = true;
        try { video.pause(); } catch (e) {}
        try { video.currentTime = 0; } catch (e) {}
        resolve(Math.max(1, Math.min(60, Math.round(fps || 24))));
      };

      // mediaTime + presentedFrames: slow phone par dropped callbacks se fps galat nahi aata
      const onFrame = (now, meta) => {
        if (resolved) return;
        if (!first) first = meta;
        frames++;
        const dt = meta.mediaTime - first.mediaTime;
        if (dt < 0.4 && frames < 120) {
          video.requestVideoFrameCallback(onFrame);
        } else {
          finish((meta.presentedFrames - first.presentedFrames) / Math.max(0.001, dt));
        }
      };

      try { video.currentTime = 0; } catch (e) {}
      video.play().then(() => {
        if (typeof video.requestVideoFrameCallback === 'function') {
          video.requestVideoFrameCallback(onFrame);
        } else finish(24);
      }).catch(() => finish(24));

      setTimeout(() => finish(24), 1200);
    });
  }

  // Phone memory limit: saare frames ke total pixels
  const MAX_TOTAL_PIXELS = 120 * 1000 * 1000;

  // Jo pixel source video me (lagbhag) nahi badla, uska pichla color hi rakho.
  // Isse dithering ka shor har frame me dobara save nahi hota = GIF chhoti.
  function stabilizeIndexed(frames, results, threshold = 10) {
    if (!results.length) return;
    const ref = new Uint8ClampedArray(frames[0].rgba);
    for (let i = 1; i < results.length; i++) {
      const cur = frames[i].rgba;
      const idx = results[i].indexed;
      const prev = results[i - 1].indexed;
      for (let px = 0, p = 0; px < idx.length; px++, p += 4) {
        const d = Math.abs(cur[p] - ref[p]) + Math.abs(cur[p + 1] - ref[p + 1]) + Math.abs(cur[p + 2] - ref[p + 2]);
        if (d <= threshold) {
          idx[px] = prev[px];
        } else {
          ref[p] = cur[p]; ref[p + 1] = cur[p + 1]; ref[p + 2] = cur[p + 2];
        }
      }
    }
  }

  function pickSampleFrames(frames) {
    const n = Math.min(frames.length, C.PALETTE_SAMPLE_FRAMES);
    const out = [];
    for (let i = 0; i < n; i++) {
      out.push(frames[Math.floor((i / Math.max(1, n - 1)) * (frames.length - 1))].rgba);
    }
    return out;
  }

  async function decodeVideoRangeMain(file, options, onProgress) {
    const startSec = Math.max(0, Number(options.startSec) || 0);
    const requestedEnd = Number(options.endSec) || 0;
    const targetFps = Math.max(1, Number(options.fps) || C.DEFAULT_VIDEO_FPS);
    const maxFrames = Math.max(1, Math.min(1800, Number(options.maxFrames) || 1800));

    const url = URL.createObjectURL(file);
    const video = document.createElement('video');
    video.preload = 'auto';
    video.muted = true;
    video.playsInline = true;
    video.src = url;

    const cleanup = () => {
      try { video.pause(); } catch (e) {}
      try { video.removeAttribute('src'); video.load(); } catch (e) {}
      URL.revokeObjectURL(url);
    };

    try {
      await new Promise((resolve, reject) => {
        if (video.readyState >= 1) return resolve();
        video.onloadedmetadata = () => resolve();
        video.onerror = () => reject(new Error('Unable to load video'));
        setTimeout(() => reject(new Error('Video metadata timeout')), 15000);
      });

      let width = video.videoWidth;
      let height = video.videoHeight;
      if (!width || !height) throw new Error('Video dimensions unavailable');

      const duration = isFinite(video.duration) ? video.duration : requestedEnd;
      const endSec = Math.min(duration, requestedEnd > 0 ? requestedEnd : duration);
      const safeEnd = Math.max(startSec + 0.05, endSec);

      // Resolution cap + memory budget decode ke time hi lagao
      const expected = Math.max(1, Math.min(maxFrames, Math.round((safeEnd - startSec) * targetFps)));
      let scale = Math.min(1, Math.sqrt(MAX_TOTAL_PIXELS / (expected * width * height)));
      const memoryLimited = scale < 0.999;
      if (options.maxSide > 0) scale = Math.min(scale, options.maxSide / Math.max(width, height));
      if (scale < 0.999) {
        width = Math.max(2, Math.round(width * scale));
        height = Math.max(2, Math.round(height * scale));
        if (memoryLimited && onProgress) {
          onProgress({ percent: 0, message: `Lambi clip: memory bachane ke liye ${width}×${height}` });
        }
      }

      const canvas = typeof OffscreenCanvas !== 'undefined'
        ? new OffscreenCanvas(width, height)
        : (() => {
            const c = document.createElement('canvas');
            c.width = width;
            c.height = height;
            return c;
          })();
      const ctx = canvas.getContext('2d', { willReadFrequently: true });

      const seekTo = (sec) => new Promise((resolve) => {
        let done = false;
        const finish = () => {
          if (done) return;
          done = true;
          video.removeEventListener('seeked', finish);
          resolve();
        };
        video.addEventListener('seeked', finish);
        try {
          video.currentTime = Math.max(0, Math.min(Math.max(0, duration - 0.02), sec));
        } catch (e) {
          finish();
        }
        setTimeout(finish, 600);
      });

      await seekTo(startSec);

      const frames = [];
      async function seekCaptureFallback() {
        const schedule = Timeline.buildSchedule({
          videoDurationSec: duration,
          fps: targetFps,
          startSec,
          endSec: safeEnd,
          maxFrames
        });

        for (let i = 0; i < schedule.frameCount; i++) {
          if (options.isCancelled && options.isCancelled()) {
            const err = new Error('Cancelled');
            err.name = 'AbortError';
            throw err;
          }
          const t = schedule.frames[i].timeSec;
          await seekTo(t);
          ctx.drawImage(video, 0, 0, width, height);
          const id = ctx.getImageData(0, 0, width, height);
          frames.push({
            index: i,
            mediaTime: t,
            rgba: new Uint8ClampedArray(id.data),
            width,
            height
          });

          if (onProgress && (i % 3 === 0 || i === schedule.frameCount - 1)) {
            onProgress({
              percent: ((i + 1) / schedule.frameCount) * 100,
              message: `Decoding frame ${i + 1}/${schedule.frameCount}`
            });
          }
        }
      }

      await seekCaptureFallback();

      const n = frames.length;
      const delaysCS = new Array(n);
      const t0 = n ? frames[0].mediaTime : startSec;
      for (let i = 0; i < n; i++) {
        const cur = frames[i].mediaTime;
        const next = (i + 1 < n) ? frames[i + 1].mediaTime : cur + 1 / targetFps;
        // Cumulative rounding: GIF ka 10ms step speed ko nahi bigadta
        delaysCS[i] = Math.max(2, Math.round((next - t0) * 100) - Math.round((cur - t0) * 100));
        frames[i].delayCS = delaysCS[i];
      }

      const actualDuration = delaysCS.reduce((a, b) => a + b, 0) / 100;
      const effectiveFps = Math.round(targetFps);

      return {
        width,
        height,
        durationSec: actualDuration,
        fps: effectiveFps,
        delaysCS,
        frames
      };
    } finally {
      cleanup();
    }
  }

  const Engine = {
    version: C.ENGINE_VERSION,
    cancelToken: null,
    pools: null,
    probeVideoFps,
    decodeVideoRangeMain,
    stabilizeIndexed,

    async init() {
      const caps = await Codec.detectCapabilities();
      return { version: this.version, capabilities: caps };
    },

    _ensurePools(cancelToken) {
      if (this.pools) return this.pools;

      const decodeUrl = resolveWorkerUrl('workers/decode-worker.js');
      const tileUrl = resolveWorkerUrl('workers/tile-diff-worker.js');
      const quantUrl = resolveWorkerUrl('workers/quant-dither-worker.js');
      const lzwUrl = resolveWorkerUrl('workers/gif-lzw-worker.js');

      this.pools = {
        decode: new Scheduler.WorkerPool([decodeUrl], cancelToken),
        tile: new Scheduler.WorkerPool([tileUrl, tileUrl], cancelToken),
        quant: new Scheduler.WorkerPool([quantUrl, quantUrl], cancelToken),
        lzw: new Scheduler.WorkerPool([lzwUrl], cancelToken)
      };

      return this.pools;
    },

    cancel() {
      if (this.cancelToken) this.cancelToken.cancel('User cancelled');
      if (this.pools) Object.values(this.pools).forEach(p => p.terminateAll());
      this.cancelToken = null;
      this.pools = null;
    },

    async loadMetadata(file) {
      const url = URL.createObjectURL(file);
      const video = document.createElement('video');
      video.preload = 'metadata';
      video.muted = true;
      video.playsInline = true;
      video.src = url;

      try {
        await new Promise((resolve, reject) => {
          if (video.readyState >= 1) return resolve();
          video.onloadedmetadata = () => resolve();
          video.onerror = () => reject(new Error('Unable to load video metadata'));
          setTimeout(() => reject(new Error('Video metadata timeout')), 15000);
        });

        const fps = await probeVideoFps(video);

        return {
          duration: isFinite(video.duration) ? video.duration : 0,
          width: video.videoWidth || 0,
          height: video.videoHeight || 0,
          name: file.name || 'video',
          size: file.size || 0,
          type: file.type || 'video/mp4',
          fps
        };
      } finally {
        try { video.removeAttribute('src'); video.load(); } catch (e) {}
        URL.revokeObjectURL(url);
      }
    },

    async generateVideoToGif(file, options = {}, onProgress = null, externalCancelToken = null) {
      const cancelToken = externalCancelToken || new CancellationToken();
      this.cancelToken = cancelToken;
      MemoryGuard.reset();

      const pools = this._ensurePools(cancelToken);

      // IMPORTANT: declare outside try so finally can safely access it
      let targetW = 0;
      let targetH = 0;
      let reservedPixels = 0;

      const report = (percent, message) => {
        if (onProgress) {
          try {
            onProgress({ percent: Math.max(0, Math.min(100, percent)), message });
          } catch (e) {}
        }
      };

      try {
        report(1, 'Reading video metadata...');
        const meta = options.videoMeta || await this.loadMetadata(file);
        cancelToken.throwIfCancelled();

        if (!meta.width || !meta.height || !meta.duration) {
          throw new Error('Invalid video metadata');
        }

        const startSec = options.startSec != null ? Number(options.startSec) : 0;
        const endSec = options.endSec != null ? Number(options.endSec) : meta.duration;
        const effectiveFps = options.fps && Number(options.fps) > 0
          ? Number(options.fps)
          : (meta.fps || C.DEFAULT_VIDEO_FPS);

        targetW = meta.width;
        targetH = meta.height;

        if (options.resolutionCap && options.resolutionCap > 0) {
          const maxSide = Math.max(meta.width, meta.height);
          if (maxSide > options.resolutionCap) {
            const scale = options.resolutionCap / maxSide;
            targetW = Math.max(2, Math.round(meta.width * scale));
            targetH = Math.max(2, Math.round(meta.height * scale));
          }
        }

        if (options.targetSizeMB > 0 && !options.resolutionCap) {
          const est = Bitrate.estimateGifBytes({
            width: targetW,
            height: targetH,
            fps: effectiveFps,
            durationSec: Math.max(0.1, endSec - startSec)
          });

          const targetBytes = options.targetSizeMB * 1024 * 1024;
          if (est > targetBytes) {
            const rec = Bitrate.recommendScaleForTarget({
              width: targetW,
              height: targetH,
              targetBytes,
              durationSec: Math.max(0.1, endSec - startSec),
              fps: effectiveFps
            });

            if (rec.scale < 0.995) {
              targetW = Math.max(2, Math.round((targetW * rec.scale) / 2) * 2);
              targetH = Math.max(2, Math.round((targetH * rec.scale) / 2) * 2);
            }
          }
        }

        reservedPixels = targetW * targetH * 10;
        MemoryGuard.reservePixels(reservedPixels);

        report(5, 'Decoding frames at original cadence...');
        const decoded = await decodeVideoRangeMain(file, {
          startSec,
          endSec,
          fps: effectiveFps,
          maxFrames: 1800,
          maxSide: Math.max(targetW, targetH),
          isCancelled: () => cancelToken.cancelled
        }, (p) => report(5 + (p.percent || 0) * 0.2, p.message));

        cancelToken.throwIfCancelled();

        let frames = decoded.frames;
        let width = decoded.width;
        let height = decoded.height;

        report(28, 'Building perceptual OKLab palette...');
        const sampleCount = Math.min(frames.length, C.PALETTE_SAMPLE_FRAMES);
        const sampleFrames = [];

        for (let i = 0; i < sampleCount; i++) {
          const idx = Math.floor((i / Math.max(1, sampleCount - 1)) * (frames.length - 1));
          sampleFrames.push(frames[idx].rgba);
        }

        const palResult = await pools.quant.run({
          action: 'buildPalette',
          payload: {
            frames: sampleFrames,
            width,
            height,
            maxColors: options.maxColors || 255
          }
        });

        cancelToken.throwIfCancelled();

        const paletteObj = palResult.palette;
        const neighborTable = palResult.neighbors;

        report(38, `Quantizing & dithering ${frames.length} frames...`);
        const quantTasks = frames.map((f, i) => ({
          index: i,
          run: () => pools.quant.run({
            action: 'quantizeFrame',
            payload: {
              rgba: f.rgba,
              width,
              height,
              paletteRgb: paletteObj.rgb.buffer,
              ditherMode: options.ditherMode || 'anchored_hybrid',
              ditherStrength: options.ditherStrength != null ? options.ditherStrength : 0.85
            }
          })
        }));

        const indexedResults = await Scheduler.runOrdered(quantTasks, C.QUANT_DITHER_WORKERS, {
          cancelToken,
          onProgress: (done, total) => report(38 + (done / total) * 32, `Quantizing frames ${done}/${total}`)
        });

        cancelToken.throwIfCancelled();

        stabilizeIndexed(frames, indexedResults);

        report(72, 'Computing tile deltas & sub-rectangles...');
        const framesIndexed = [];
        const rects = [];
        const disposals = [];
        const delaysCS = decoded.delaysCS || Time.buildDelayTableCS(frames.length, effectiveFps);

        for (let i = 0; i < indexedResults.length; i++) {
          const curIdx = indexedResults[i].indexed;
          const prevIdx = i > 0 ? indexedResults[i - 1].indexed : null;
          const delta = Disposal.analyzeFrameDelta(prevIdx, curIdx, width, height);

          if (delta.exactSame) {
            framesIndexed.push(new Uint8Array([curIdx[0]]));
            rects.push({ x: 0, y: 0, w: 1, h: 1 });
            disposals.push(C.DISPOSAL_KEEP);
          } else {
            const sub = Disposal.extractSubRectPixels(curIdx, width, delta.rect, delta.changedMask);
            framesIndexed.push(sub.pixels);
            rects.push(delta.rect);
            disposals.push(delta.disposal);
          }
        }

        report(80, 'Encoding continuous LZW & assembling GIF89a...');
        const assembled = await pools.lzw.run({
          action: 'assembleGif',
          payload: {
            width,
            height,
            paletteRgb: paletteObj.rgb.buffer,
            loop: options.loop != null ? options.loop : C.GIF_LOOP_INFINITE,
            lossy: options.lossy != null ? !!options.lossy : true,
            neighborTable,
            framesIndexed,
            rects,
            delaysCS,
            disposals
          },
          transfer: [paletteObj.rgb.buffer],
          onProgress: (p) => report(80 + (p.percent || 0) * 0.19, p.message)
        });

        cancelToken.throwIfCancelled();

        const blob = new Blob([assembled.bytes], { type: 'image/gif' });
        const targetBytes = options.targetSizeMB > 0 ? options.targetSizeMB * 1024 * 1024 : 0;

        if (targetBytes > 0 && blob.size > targetBytes * 1.05 && (options._retry || 0) < 3) {
          report(94, `Target size check: ${Bitrate.formatBytes(blob.size)} > ${options.targetSizeMB} MB. Auto-tuning...`);
          const ratio = Math.sqrt(targetBytes / blob.size);
          const retryOpts = Object.assign({}, options, {
            _retry: (options._retry || 0) + 1,
            videoMeta: meta,
            resolutionCap: Math.max(64, Math.round(Math.max(width, height) * ratio * 0.95)),
            lossy: true
          });
          return await this.generateVideoToGif(file, retryOpts, onProgress, cancelToken);
        }

        report(100, `Done: ${Bitrate.formatBytes(blob.size)} · ${width}×${height} · ${effectiveFps} fps`);

        return {
          blob,
          filename: options.outputName || (String(file.name || 'video').replace(/\.[^.]+$/, '') + '_gifslab.gif'),
          size: blob.size,
          width,
          height,
          fps: effectiveFps,
          duration: decoded.durationSec,
          frameCount: frames.length,
          format: 'gif',
          paletteSize: paletteObj.size,
          loop: options.loop != null ? options.loop : C.GIF_LOOP_INFINITE
        };
      } catch (err) {
        if (err.name !== 'AbortError') Logger.error('generateVideoToGif failed:', err);
        throw err;
      } finally {
        if (reservedPixels > 0) MemoryGuard.releasePixels(reservedPixels);
      }
    },

    async encodeFramesToGif(frames, options = {}, onProgress = null) {
      const cancelToken = new CancellationToken();
      this.cancelToken = cancelToken;
      const pools = this._ensurePools(cancelToken);

      if (!frames || !frames.length) throw new Error('No frames to encode');
      const width = options.width || frames[0].width;
      const height = options.height || frames[0].height;
      if (!width || !height) throw new Error('Invalid frame dimensions');

      const report = (percent, message) => {
        if (onProgress) {
          try { onProgress({ percent, message }); } catch (e) {}
        }
      };

      try {
        report(10, 'Building palette...');
        const sampleFrames = pickSampleFrames(frames);
        const palResult = await pools.quant.run({
          action: 'buildPalette',
          payload: { frames: sampleFrames, width, height, maxColors: options.maxColors || 255 }
        });

        const paletteObj = palResult.palette;
        const neighborTable = palResult.neighbors;

        report(25, 'Dithering frames...');
        const quantTasks = frames.map((f, i) => ({
          index: i,
          run: () => pools.quant.run({
            action: 'quantizeFrame',
            payload: {
              rgba: f.rgba,
              width,
              height,
              paletteRgb: paletteObj.rgb.buffer,
              ditherMode: options.ditherMode || 'anchored_hybrid',
              ditherStrength: options.ditherStrength != null ? options.ditherStrength : 0.85
            }
          })
        }));

        const quantized = await Scheduler.runOrdered(quantTasks, C.QUANT_DITHER_WORKERS, {
          cancelToken,
          onProgress: (done, total) => report(25 + (done / total) * 40, `Quantizing frames ${done}/${total}`)
        });

        stabilizeIndexed(frames, quantized);

        const framesIndexed = [];
        const rects = [];
        const disposals = [];
        const delaysCS = options.delaysCS || frames.map(f => f.delayCS || 4);

        for (let i = 0; i < quantized.length; i++) {
          const curIdx = quantized[i].indexed;
          const prevIdx = i > 0 ? quantized[i - 1].indexed : null;
          const delta = Disposal.analyzeFrameDelta(prevIdx, curIdx, width, height);

          if (delta.exactSame) {
            framesIndexed.push(new Uint8Array([curIdx[0]]));
            rects.push({ x: 0, y: 0, w: 1, h: 1 });
            disposals.push(C.DISPOSAL_KEEP);
          } else {
            const sub = Disposal.extractSubRectPixels(curIdx, width, delta.rect, delta.changedMask);
            framesIndexed.push(sub.pixels);
            rects.push(delta.rect);
            disposals.push(delta.disposal);
          }
        }

        report(75, 'Assembling GIF89a...');
        const assembled = await pools.lzw.run({
          action: 'assembleGif',
          payload: {
            width,
            height,
            paletteRgb: paletteObj.rgb.buffer,
            loop: options.loop != null ? options.loop : 0,
            lossy: options.lossy != null ? !!options.lossy : true,
            neighborTable,
            framesIndexed,
            rects,
            delaysCS,
            disposals
          },
          transfer: [paletteObj.rgb.buffer]
        });

        const blob = new Blob([assembled.bytes], { type: 'image/gif' });

        report(100, `GIF ready: ${Bitrate.formatBytes(blob.size)}`);

        return {
          blob,
          filename: options.filename || 'gifslab.gif',
          size: blob.size,
          width,
          height,
          fps: options.fps || 24,
          duration: delaysCS.reduce((a, b) => a + b, 0) / 100,
          frameCount: frames.length,
          format: 'gif'
        };
      } finally {
        MemoryGuard.reset();
      }
    },

    async decodeGif(blob) {
      return await GifDecoder.decode(blob);
    },

    async compressGif(blob, options = {}, onProgress = null) {
      const report = (p, m) => {
        if (onProgress) {
          try { onProgress({ percent: p, message: m }); } catch (e) {}
        }
      };

      report(10, 'Decoding GIF frames...');
      const decoded = await this.decodeGif(blob);

      let width = decoded.width;
      let height = decoded.height;
      const targetBytes = options.targetSizeMB > 0 ? options.targetSizeMB * 1024 * 1024 : 0;

      if (options.maxSide > 0 && Math.max(width, height) > options.maxSide) {
        const scale = options.maxSide / Math.max(width, height);
        const newW = Math.max(2, Math.round(width * scale));
        const newH = Math.max(2, Math.round(height * scale));
        const scratch = MemoryGuard.acquireScratchCanvas(newW, newH);
        const ctx = scratch.getContext('2d', { willReadFrequently: true });

        for (const f of decoded.frames) {
          const sCanvas = MemoryGuard.acquireScratchCanvas(width, height);
          sCanvas.getContext('2d').putImageData(
            new ImageData(new Uint8ClampedArray(f.rgba), width, height),
            0,
            0
          );
          ctx.drawImage(sCanvas, 0, 0, newW, newH);
          f.rgba = new Uint8ClampedArray(ctx.getImageData(0, 0, newW, newH).data);
          f.width = newW;
          f.height = newH;
        }

        width = newW;
        height = newH;
      }

      const delaysCS = decoded.frames.map(f => f.delayCS || 4);

      const result = await this.encodeFramesToGif(decoded.frames, {
        width,
        height,
        delaysCS,
        loop: options.loop != null ? options.loop : 0,
        ditherMode: options.ditherMode || 'anchored_hybrid',
        ditherStrength: options.ditherStrength != null ? options.ditherStrength : 0.85,
        lossy: true,
        filename: options.filename || 'compressed_gifslab.gif'
      }, (p) => report(30 + p.percent * 0.65, p.message));

      if (targetBytes > 0 && result.size > targetBytes * 1.05 && !options._retry) {
        const ratio = Math.sqrt(targetBytes / result.size);
        return await this.compressGif(blob, Object.assign({}, options, {
          _retry: true,
          maxSide: options.maxSide || Math.round(Math.max(width, height) * ratio),
          ditherStrength: 0.5
        }), onProgress);
      }

      report(100, `Compressed GIF: ${Bitrate.formatBytes(result.size)}`);
      return result;
    },

    async gifToVideo(gifBlob, options = {}, onProgress = null) {
      const report = (p, m) => {
        if (onProgress) {
          try { onProgress({ percent: p, message: m }); } catch (e) {}
        }
      };

      report(10, 'Decoding GIF frames...');
      const decoded = await this.decodeGif(gifBlob);

      const width = options.width || decoded.width;
      const height = options.height || decoded.height;
      const fps = options.fps || 24;
      const container = options.container || 'mp4';

      const picked = await Codec.pickVideoCodec(container, width, height, options.bitrate || 1500000, fps);
      if (!picked) throw new Error('No WebCodecs video encoder available for ' + container);

      const chunks = [];
      let avcC = null;

      const encoder = new VideoEncoder({
        output: (chunk, meta) => {
          const data = new Uint8Array(chunk.byteLength);
          chunk.copyTo(data);
          chunks.push({
            data,
            timestampUs: chunk.timestamp,
            durationUs: chunk.duration,
            isKey: chunk.type === 'key'
          });
          if (meta && meta.decoderConfig && meta.decoderConfig.description) {
            avcC = meta.decoderConfig.description;
          }
        },
        error: (e) => Logger.error('VideoEncoder error', e)
      });

      encoder.configure(picked.config);

      const delaysCS = decoded.frames.map(f => f.delayCS || 4);
      let accMs = 0;

      for (let i = 0; i < decoded.frames.length; i++) {
        const f = decoded.frames[i];
        const scratch = MemoryGuard.acquireScratchCanvas(width, height);
        const ctx = scratch.getContext('2d');
        const sCanvas = MemoryGuard.acquireScratchCanvas(decoded.width, decoded.height);
        sCanvas.getContext('2d').putImageData(
          new ImageData(new Uint8ClampedArray(f.rgba), decoded.width, decoded.height),
          0,
          0
        );
        ctx.drawImage(sCanvas, 0, 0, width, height);

        const frame = new VideoFrame(scratch, {
          timestamp: Math.round(accMs * 1000),
          duration: Math.round((delaysCS[i] * 10) * 1000)
        });

        encoder.encode(frame, { keyFrame: i === 0 || i % Math.max(1, Math.round(fps)) === 0 });
        frame.close();
        accMs += delaysCS[i] * 10;

        if (i % 5 === 0 || i === decoded.frames.length - 1) {
          report(20 + (i / decoded.frames.length) * 60, `Encoding video frame ${i + 1}/${decoded.frames.length}`);
        }
      }

      await encoder.flush();
      encoder.close();

      const muxer = new VideoMuxer({
        container: picked.container,
        width,
        height,
        fps,
        avcC
      });

      for (const c of chunks) muxer.addVideoChunk(c.data, c);

      const outBlob = muxer.finalize(accMs);

      report(100, `Video ready: ${Bitrate.formatBytes(outBlob.size)}`);

      return {
        blob: outBlob,
        filename: options.filename || `gifslab_${Date.now()}.${picked.container}`,
        size: outBlob.size,
        width,
        height,
        fps,
        duration: accMs / 1000,
        format: picked.container
      };
    },

    async imagesToGif(files, options = {}, onProgress = null) {
      const cancelToken = new CancellationToken();
      const pools = this._ensurePools(cancelToken);
      const decoded = await pools.decode.run({ action: 'decodeImages', payload: { files } });

      const delaysCS = files.map(() => options.delayCS || 10);

      return await this.encodeFramesToGif(decoded.frames, {
        width: decoded.width,
        height: decoded.height,
        delaysCS,
        filename: options.filename || 'images_gifslab.gif',
        loop: options.loop != null ? options.loop : 0,
        ditherMode: options.ditherMode || 'anchored_hybrid',
        ditherStrength: options.ditherStrength != null ? options.ditherStrength : 0.85
      }, onProgress);
    },

    async gifToImages(gifBlob, options = {}) {
      const decoded = await this.decodeGif(gifBlob);
      const images = [];

      for (let i = 0; i < decoded.frames.length; i++) {
        const f = decoded.frames[i];
        const canvas = MemoryGuard.acquireScratchCanvas(decoded.width, decoded.height);
        const ctx = canvas.getContext('2d');
        ctx.putImageData(new ImageData(new Uint8ClampedArray(f.rgba), decoded.width, decoded.height), 0, 0);

        const blob = await new Promise((res) => {
          const mime = options.mime || 'image/png';
          if (canvas.convertToBlob) canvas.convertToBlob({ type: mime }).then(res);
          else canvas.toBlob(res, mime);
        });

        images.push({ blob, index: i, delayCS: f.delayCS });
      }

      return { images, width: decoded.width, height: decoded.height, frameCount: images.length };
    }
  };

  root.GifsLabEngine = Engine;
  if (!root.PreviewerEngine) root.PreviewerEngine = Engine;
})(window);
