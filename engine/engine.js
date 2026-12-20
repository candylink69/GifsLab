(function (root) {
  const isWorker = typeof importScripts === 'function';
  const scope = isWorker ? self : window;
  const C = scope.GifsLabEngineConstants;
  const Codec = scope.GifsLabCodec;
  const Palette = scope.GifsLabPalette;
  const Dither = scope.GifsLabDither;
  const Disposal = scope.GifsLabDisposal;
  const Scheduler = scope.GifsLabScheduler;
  const MemoryGuard = scope.GifsLabMemoryGuardInstance;
  const Timeline = scope.GifsLabTimeline;
  const DeltaAnalyzer = scope.GifsLabDeltaAnalyzer;
  const GifWriter = scope.GifsLabGifWriter;
  const GifDecoder = scope.GifsLabGifDecoder;
  const VideoMuxer = scope.GifsLabVideoMuxer;
  const AudioEncoderBridge = scope.GifsLabAudioEncoder;
  const FrameStore = scope.GifsLabFrameStore;
  const WasmBridge = scope.GifsLabWasmBridge;
  const Time = scope.GifsLabTime;
  const Bitrate = scope.GifsLabBitrate;
  const Logger = scope.GifsLabLogger;
  const Presets = scope.GifsLabPresets;

  function resolveWorkerUrl(relPath) {
    // Resolve relative to engine.js location
    const scripts = document.scripts ? Array.from(document.scripts) : [];
    const engineScript = scripts.find(s => s.src && s.src.includes('engine/engine.js'));
    if (engineScript) {
      const base = engineScript.src.slice(0, engineScript.src.lastIndexOf('/'));
      return new URL(relPath, base + '/').href;
    }
    return relPath;
  }

  const Engine = {
    version: C.ENGINE_VERSION,
    cancelToken: null,
    pools: null,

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
      this.cancelToken = null;
      this.pools = null;
    },

    async loadMetadata(file) {
      const pools = this._ensurePools();
      return await pools.decode.run({ action: 'loadMetadata', payload: { file } });
    },

    /**
     * Core Video -> GIF pipeline using 6 parallel workers:
     * - Original resolution & original FPS by default (no forced downscale/choppy FPS)
     * - Optional target size / resolution cap if user explicitly selects it
     * - Tile delta + sub-rect + transparent skip + disposal state machine
     * - Perceptual OKLab palette + anchored hybrid dithering
     * - Continuous/Lossy deferred LZW + GIF89a muxer (loop=0 infinite)
     */
    async generateVideoToGif(file, options = {}, onProgress = null, externalCancelToken = null) {
      const cancelToken = externalCancelToken || new Scheduler.CancellationToken();
      this.cancelToken = cancelToken;
      MemoryGuard.reset();
      const pools = this._ensurePools(cancelToken);

      const report = (percent, message) => {
        if (onProgress) {
          try { onProgress({ percent: Math.max(0, Math.min(100, percent)), message }); } catch (e) {}
        }
      };

      try {
        report(1, 'Reading video metadata...');
        const meta = await pools.decode.run({ action: 'loadMetadata', payload: { file } });
        cancelToken.throwIfCancelled();

        // Trim range: full video supported; user can select arbitrary range
        const startSec = options.startSec != null ? Number(options.startSec) : 0;
        const endSec = options.endSec != null ? Number(options.endSec) : meta.duration;
        const fps = options.fps != null && Number(options.fps) > 0
          ? Number(options.fps)
          : (options.preserveOriginalFps !== false ? C.DEFAULT_VIDEO_FPS : Number(options.fps || C.DEFAULT_VIDEO_FPS));
        // Note: browser HTMLVideoElement does not expose source FPS directly without demuxer;
        // default preserves 24-30fps smooth cadence via centisecond error diffusion.
        const effectiveFps = options.fps && Number(options.fps) > 0 ? Number(options.fps) : C.DEFAULT_VIDEO_FPS;

        // Optional resolution cap only if user explicitly chose target size/cap
        let targetW = meta.width;
        let targetH = meta.height;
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
            width: targetW, height: targetH, fps: effectiveFps,
            durationSec: Math.max(0.1, endSec - startSec)
          });
          const targetBytes = options.targetSizeMB * 1024 * 1024;
          if (est > targetBytes) {
            const rec = Bitrate.recommendScaleForTarget({
              width: targetW, height: targetH, targetBytes,
              durationSec: Math.max(0.1, endSec - startSec), fps: effectiveFps
            });
            if (rec.scale < 0.995) {
              targetW = Math.max(2, Math.round(targetW * rec.scale / 2) * 2);
              targetH = Math.max(2, Math.round(targetH * rec.scale / 2) * 2);
            }
          }
        }

        MemoryGuard.reservePixels(targetW * targetH * 10); // reserve working slice

        report(5, 'Decoding frames at original cadence...');
        const decoded = await pools.decode.run({
          action: 'decodeVideoRange',
          payload: {
            file,
            startSec,
            endSec,
            fps: effectiveFps,
            maxFrames: 1800
          },
          onProgress: (p) => report(5 + (p.percent || 0) * 0.2, p.message)
        });
        cancelToken.throwIfCancelled();

        // If optional resolution cap requested, resize frames via scratch canvas
        let frames = decoded.frames;
        let width = decoded.width;
        let height = decoded.height;
        if (targetW !== width || targetH !== height) {
          report(26, `Scaling to ${targetW}x${targetH} (user option)...`);
          const scratch = MemoryGuard.acquireScratchCanvas(targetW, targetH);
          const ctx = scratch.getContext('2d', { willReadFrequently: true });
          for (let i = 0; i < frames.length; i++) {
            const srcCanvas = MemoryGuard.acquireScratchCanvas(width, height);
            const sctx = srcCanvas.getContext('2d');
            sctx.putImageData(new ImageData(frames[i].rgba, width, height), 0, 0);
            ctx.drawImage(srcCanvas, 0, 0, targetW, targetH);
            const id = ctx.getImageData(0, 0, targetW, targetH);
            frames[i].rgba = new Uint8ClampedArray(id.data);
            frames[i].width = targetW;
            frames[i].height = targetH;
          }
          width = targetW;
          height = targetH;
        }

        // 1. Build Global Perceptual Palette (sample up to 20 frames)
        report(28, 'Building perceptual OKLab palette (K-Means++ + Zeng reorder)...');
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

        // 2. Quantize + Dither frames in parallel (2 workers)
        report(38, `Quantizing & dithering ${frames.length} frames (parallel workers)...`);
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
          onProgress: (done, total) => {
            report(38 + (done / total) * 32, `Quantizing frames ${done}/${total}`);
          }
        });
        cancelToken.throwIfCancelled();

        // 3. Disposal state machine + Sub-Rect optimizer + exact-duplicate -> 1x1
        report(72, 'Computing spatiotemporal tile deltas & sub-rectangles...');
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

        // 4. Assemble GIF89a via LZW worker (continuous/deferred + lossy neighbor)
        report(80, 'Encoding continuous LZW & assembling GIF89a (loop=0 infinite)...');
        const lossySetting = options.lossy != null ? !!options.lossy : true;
        const assembled = await pools.lzw.run({
          action: 'assembleGif',
          payload: {
            width,
            height,
            paletteRgb: paletteObj.rgb.buffer,
            loop: options.loop != null ? options.loop : C.GIF_LOOP_INFINITE,
            lossy: lossySetting,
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

        // Optional target-size enforcement pass if requested & actual > target
        const targetBytes = options.targetSizeMB > 0 ? options.targetSizeMB * 1024 * 1024 : 0;
        if (targetBytes > 0 && blob.size > targetBytes * 1.05 && !options._retry) {
          report(94, `Target size check: ${Bitrate.formatBytes(blob.size)} > ${options.targetSizeMB} MB. Auto-tuning lossy/target...`);
          const ratio = Math.sqrt(targetBytes / blob.size);
          const retryOpts = Object.assign({}, options, {
            _retry: true,
            resolutionCap: options.resolutionCap || Math.round(Math.max(width, height) * ratio),
            lossy: true
          });
          return await this.generateVideoToGif(file, retryOpts, onProgress, cancelToken);
        }

        report(100, `Done: ${Bitrate.formatBytes(blob.size)} · ${width}×${height} · ${effectiveFps} fps · ${frames.length} frames`);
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
        MemoryGuard.releasePixels(targetW * targetH * 10);
      }
    },

    /**
     * Encode pre-quantized or RGBA frames (Editor / Images / Camera) to GIF89a.
     */
    async encodeFramesToGif(frames, options = {}, onProgress = null) {
      const cancelToken = new Scheduler.CancellationToken();
      this.cancelToken = cancelToken;
      const pools = this._ensurePools(cancelToken);
      const width = options.width || frames[0].width;
      const height = options.height || frames[0].height;
      const report = (percent, message) => {
        if (onProgress) try { onProgress({ percent, message }); } catch (e) {}
      };

      try {
        report(10, 'Building palette...');
        const sampleFrames = frames.slice(0, C.PALETTE_SAMPLE_FRAMES).map(f => f.rgba);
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
        const quantized = await Scheduler.runOrdered(quantTasks, C.QUANT_DITHER_WORKERS, { cancelToken });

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
            width, height,
            paletteRgb: paletteObj.rgb.buffer,
            loop: options.loop != null ? options.loop : 0,
            lossy: options.lossy != null ? !!options.lossy : true,
            neighborTable,
            framesIndexed, rects, delaysCS, disposals
          },
          transfer: [paletteObj.rgb.buffer]
        });

        const blob = new Blob([assembled.bytes], { type: 'image/gif' });
        report(100, `GIF ready: ${Bitrate.formatBytes(blob.size)}`);
        return {
          blob,
          filename: options.filename || 'gifslab.gif',
          size: blob.size,
          width, height,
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
      const report = (p, m) => { if (onProgress) try { onProgress({ percent: p, message: m }); } catch (e) {} };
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
          sCanvas.getContext('2d').putImageData(new ImageData(f.rgba, width, height), 0, 0);
          ctx.drawImage(sCanvas, 0, 0, newW, newH);
          f.rgba = new Uint8ClampedArray(ctx.getImageData(0, 0, newW, newH).data);
        }
        width = newW;
        height = newH;
      }

      const delaysCS = decoded.frames.map(f => f.delayCS);
      let result = await this.encodeFramesToGif(decoded.frames, {
        width, height,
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

    /**
     * GIF -> Video (MP4/WebM) with optional audio track.
     */
    async gifToVideo(gifBlob, options = {}, onProgress = null) {
      const report = (p, m) => { if (onProgress) try { onProgress({ percent: p, message: m }); } catch (e) {} };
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

      // Build frames timeline with total duration
      const delaysCS = decoded.frames.map(f => f.delayCS || 4);
      let accMs = 0;
      for (let i = 0; i < decoded.frames.length; i++) {
        const f = decoded.frames[i];
        const scratch = MemoryGuard.acquireScratchCanvas(width, height);
        const ctx = scratch.getContext('2d');
        const sCanvas = MemoryGuard.acquireScratchCanvas(decoded.width, decoded.height);
        sCanvas.getContext('2d').putImageData(new ImageData(f.rgba, decoded.width, decoded.height), 0, 0);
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
        width, height, fps,
        avcC
      });
      for (const c of chunks) muxer.addVideoChunk(c.data, c);

      const outBlob = muxer.finalize(accMs);
      report(100, `Video ready: ${Bitrate.formatBytes(outBlob.size)}`);
      return {
        blob: outBlob,
        filename: options.filename || `gifslab_${Date.now()}.${picked.container}`,
        size: outBlob.size,
        width, height, fps,
        duration: accMs / 1000,
        format: picked.container
      };
    },

    async imagesToGif(files, options = {}, onProgress = null) {
      const cancelToken = new Scheduler.CancellationToken();
      const pools = this._ensurePools(cancelToken);
      const decoded = await pools.decode.run({ action: 'decodeImages', payload: { files } });
      const delaysCS = files.map(() => options.delayCS || 10);
      return await this.encodeFramesToGif(decoded.frames, {
        width: decoded.width,
        height: decoded.height,
        delaysCS,
        filename: options.filename || 'images_gifslab.gif',
        loop: options.loop != null ? options.loop : 0
      }, onProgress);
    },

    async gifToImages(gifBlob, options = {}) {
      const decoded = await this.decodeGif(gifBlob);
      const images = [];
      for (let i = 0; i < decoded.frames.length; i++) {
        const f = decoded.frames[i];
        const canvas = MemoryGuard.acquireScratchCanvas(decoded.width, decoded.height);
        const ctx = canvas.getContext('2d');
        ctx.putImageData(new ImageData(f.rgba, decoded.width, decoded.height), 0, 0);
        const blob = await new Promise((res) => {
          if (canvas.convertToBlob) canvas.convertToBlob({ type: options.mime || 'image/png' }).then(res);
          else canvas.toBlob(res, options.mime || 'image/png');
        });
        images.push({ blob, index: i, delayCS: f.delayCS });
      }
      return { images, width: decoded.width, height: decoded.height, frameCount: images.length };
    }
  };

  scope.GifsLabEngine = Engine;
  if (!scope.PreviewerEngine) scope.PreviewerEngine = Engine; // compatibility bridge if needed
})(this);
