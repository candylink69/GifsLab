(function (root) {
  const $ = id => document.getElementById(id);
  const Color = root.GifsLabColor;

  /**
   * GifsLab Editor Core:
   * - Live preview canvas renderer (crop, zoom, pan, rotate, flip, color filters, overlays, redactions)
   * - Undo/Redo stack with byte-budgeted snapshots
   * - Frame-level RGBA transform for final GIF encode
   * - Playback controller for video / GIF frame sequences
   */
  const EditorUI = {
    state: null,
    undoStack: [],
    redoStack: [],
    maxHistory: 30,
    previewRaf: 0,
    playback: {
      active: false,
      frames: [],
      index: 0,
      startTime: 0,
      mode: 'normal',
      reverse: false,
      boomerang: false,
      speed: 1
    },

    defaultEditState() {
      return {
        crop: { x: 0, y: 0, w: 1, h: 1 }, // normalized 0..1
        aspect: 'free',
        rotate: 0,
        flipH: false,
        flipV: false,
        zoom: 1,
        panX: 0,
        panY: 0,
        speed: 1,
        reverse: false,
        boomerang: false,
        filters: {
          brightness: 100,
          contrast: 100,
          saturation: 100,
          hue: 0,
          blur: 0,
          grayscale: 0,
          sepia: 0,
          invert: 0
        },
        overlays: [], // { id, type:'text'|'image', ... }
        redactions: [], // { id, x,y,w,h (0..1), mode:'pixelate'|'blur'|'black' }
        frameOrder: null, // array of indices or null
        background: '#000000'
      };
    },

    init(workspace) {
      this.workspace = workspace;
      this.state = this.defaultEditState();
      this.undoStack = [];
      this.redoStack = [];
      return this;
    },

    pushHistory() {
      const snap = JSON.stringify(this.state);
      if (this.undoStack[this.undoStack.length - 1] === snap) return;
      this.undoStack.push(snap);
      if (this.undoStack.length > this.maxHistory) this.undoStack.shift();
      this.redoStack = [];
      this.workspace?.updateUndoRedoButtons?.();
    },

    undo() {
      if (this.undoStack.length <= 1) return;
      const cur = this.undoStack.pop();
      this.redoStack.push(cur);
      this.state = JSON.parse(this.undoStack[this.undoStack.length - 1]);
      this.renderPreview();
      this.workspace?.updateUndoRedoButtons?.();
      this.workspace?.refreshToolPanel?.();
      this.workspace?.computeEstimate?.();
    },

    redo() {
      if (!this.redoStack.length) return;
      const next = this.redoStack.pop();
      this.undoStack.push(next);
      this.state = JSON.parse(next);
      this.renderPreview();
      this.workspace?.updateUndoRedoButtons?.();
      this.workspace?.refreshToolPanel?.();
      this.workspace?.computeEstimate?.();
    },

    reset() {
      this.state = this.defaultEditState();
      this.pushHistory();
      this.renderPreview();
      this.workspace?.refreshToolPanel?.();
      this.workspace?.computeEstimate?.();
    },

    _buildFilterString(f) {
      if (!f) return 'none';
      const parts = [];
      if (f.brightness !== 100) parts.push(`brightness(${f.brightness}%)`);
      if (f.contrast !== 100) parts.push(`contrast(${f.contrast}%)`);
      if (f.saturation !== 100) parts.push(`saturate(${f.saturation}%)`);
      if (f.hue) parts.push(`hue-rotate(${f.hue}deg)`);
      if (f.blur > 0) parts.push(`blur(${f.blur}px)`);
      if (f.grayscale > 0) parts.push(`grayscale(${f.grayscale}%)`);
      if (f.sepia > 0) parts.push(`sepia(${f.sepia}%)`);
      if (f.invert > 0) parts.push(`invert(${f.invert}%)`);
      return parts.length ? parts.join(' ') : 'none';
    },

    getOutputDimensions(srcW, srcH) {
      const crop = this.state.crop || { x: 0, y: 0, w: 1, h: 1 };
      let cw = Math.max(2, Math.round(srcW * crop.w));
      let ch = Math.max(2, Math.round(srcH * crop.h));
      if (this.state.rotate === 90 || this.state.rotate === 270) {
        [cw, ch] = [ch, cw];
      }
      return { width: cw, height: ch };
    },

    /**
     * Render a frame/canvas/video frame onto target canvas with all active edits applied.
     */
    renderToCanvas(targetCanvas, source, srcW, srcH, options = {}) {
      // renderToCanvas ke start me (let targetW = ... ke baad):
if (!targetW || !targetH || !isFinite(targetW) || !isFinite(targetH)) return;
      if (!targetCanvas || !source) return;
      const st = this.state || this.defaultEditState();
      const crop = st.crop || { x: 0, y: 0, w: 1, h: 1 };

      let cw = Math.max(2, Math.round(srcW * crop.w));
      let ch = Math.max(2, Math.round(srcH * crop.h));
      if (st.rotate === 90 || st.rotate === 270) {
        [cw, ch] = [ch, cw];
      }

      const targetW = options.width || cw;
      const targetH = options.height || ch;
      targetCanvas.width = targetW;
      targetCanvas.height = targetH;

      const ctx = targetCanvas.getContext('2d');
      ctx.save();
      ctx.clearRect(0, 0, targetW, targetH);

      if (st.background && st.background !== 'transparent') {
        ctx.fillStyle = st.background;
        ctx.fillRect(0, 0, targetW, targetH);
      }

      ctx.translate(targetW / 2, targetH / 2);
      ctx.rotate((st.rotate || 0) * Math.PI / 180);
      if (st.flipH) ctx.scale(-1, 1);
      if (st.flipV) ctx.scale(1, -1);

      const zoom = Math.max(0.2, Math.min(4, Number(st.zoom) || 1));
      ctx.scale(zoom, zoom);

      ctx.filter = this._buildFilterString(st.filters);

      // Draw cropped source
      const sx = Math.round(srcW * crop.x);
      const sy = Math.round(srcH * crop.y);
      const sw = Math.max(2, Math.round(srcW * crop.w));
      const sh = Math.max(2, Math.round(srcH * crop.h));

      const drawW = sw, drawH = sh;
      ctx.drawImage(source, sx, sy, sw, sh, -drawW / 2 + (st.panX || 0), -drawH / 2 + (st.panY || 0), drawW, drawH);
      ctx.filter = 'none';
      ctx.restore();

      // Overlays (drawn in output coordinates, unrotated)
      this._drawOverlays(ctx, targetW, targetH, st.overlays);
      // Redactions
      this._drawRedactions(ctx, targetW, targetH, st.redactions);
    },

    _drawOverlays(ctx, W, H, overlays) {
      if (!overlays || !overlays.length) return;
      for (const ov of overlays) {
        ctx.save();
        const x = (ov.x != null ? ov.x : 0.5) * W;
        const y = (ov.y != null ? ov.y : 0.5) * H;
        if (ov.type === 'text') {
          const fontSize = Math.max(8, Math.round((ov.size || 0.08) * H));
          ctx.font = `${ov.bold ? 'bold ' : ''}${fontSize}px ${ov.font || 'sans-serif'}`;
          ctx.textAlign = ov.align || 'center';
          ctx.textBaseline = 'middle';
          if (ov.stroke) {
            ctx.strokeStyle = ov.strokeColor || '#000';
            ctx.lineWidth = Math.max(1, fontSize * 0.08);
            ctx.strokeText(ov.text || 'GifsLab', x, y);
          }
          ctx.fillStyle = ov.color || '#ffffff';
          ctx.fillText(ov.text || 'GifsLab', x, y);
        } else if (ov.type === 'image' && ov.image) {
          const iw = (ov.w || 0.25) * W;
          const ih = (ov.h || 0.25) * H;
          ctx.globalAlpha = ov.opacity != null ? ov.opacity : 1;
          ctx.drawImage(ov.image, x - iw / 2, y - ih / 2, iw, ih);
        }
        ctx.restore();
      }
    },

    _drawRedactions(ctx, W, H, redactions) {
      if (!redactions || !redactions.length) return;
      for (const r of redactions) {
        const rx = Math.round(r.x * W);
        const ry = Math.round(r.y * H);
        const rw = Math.max(2, Math.round(r.w * W));
        const rh = Math.max(2, Math.round(r.h * H));
        ctx.save();
        if (r.mode === 'black') {
          ctx.fillStyle = '#000';
          ctx.fillRect(rx, ry, rw, rh);
        } else if (r.mode === 'blur') {
          ctx.filter = 'blur(8px)';
          ctx.drawImage(ctx.canvas, rx, ry, rw, rh, rx, ry, rw, rh);
          ctx.filter = 'none';
        } else {
          // pixelate
          const block = Math.max(4, Math.round(Math.min(rw, rh) / 8));
          const tmp = document.createElement('canvas');
          const tw = Math.max(1, Math.floor(rw / block));
          const th = Math.max(1, Math.floor(rh / block));
          tmp.width = tw; tmp.height = th;
          tmp.getContext('2d').drawImage(ctx.canvas, rx, ry, rw, rh, 0, 0, tw, th);
          ctx.imageSmoothingEnabled = false;
          ctx.drawImage(tmp, 0, 0, tw, th, rx, ry, rw, rh);
          ctx.imageSmoothingEnabled = true;
        }
        ctx.restore();
      }
    },

    /**
     * Apply edits to an RGBA frame buffer (for final encode).
     */
    transformRGBA(rgba, srcW, srcH, overrideState) {
      const st = overrideState || this.state || this.defaultEditState();
      const oldState = this.state;
      if (overrideState) this.state = overrideState;
      try {
        const { width, height } = this.getOutputDimensions(srcW, srcH);
        const srcCanvas = document.createElement('canvas');
        srcCanvas.width = srcW;
        srcCanvas.height = srcH;
        srcCanvas.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(rgba), srcW, srcH), 0, 0);

        const outCanvas = document.createElement('canvas');
        this.renderToCanvas(outCanvas, srcCanvas, srcW, srcH, { width, height });
        const outCtx = outCanvas.getContext('2d', { willReadFrequently: true });
        const id = outCtx.getImageData(0, 0, width, height);
        return {
          rgba: new Uint8ClampedArray(id.data),
          width,
          height
        };
      } finally {
        this.state = oldState;
      }
    },

    renderPreview() {
  const ws = this.workspace;
  if (!ws || !ws.canvas) return;

  if (ws.mode === 'video' && ws.videoEl) {
    const w = ws.media?.width || ws.videoEl.videoWidth || 0;
    const h = ws.media?.height || ws.videoEl.videoHeight || 0;
    if (w && h) this.renderToCanvas(ws.canvas, ws.videoEl, w, h);
    return;
  }

  if (ws.mode === 'gif' && ws.decodedFrames && ws.decodedFrames.length) {
    const idx = ws.currentFrameIndex || 0;
    const f = ws.decodedFrames[idx];
    if (!f) return;

    const fw = f.width || ws.media?.width || 0;
    const fh = f.height || ws.media?.height || 0;
    if (!fw || !fh) return;

    const srcCanvas = ws._scratchSrc || document.createElement('canvas');
    ws._scratchSrc = srcCanvas;
    srcCanvas.width = fw;
    srcCanvas.height = fh;
    srcCanvas.getContext('2d').putImageData(
      new ImageData(new Uint8ClampedArray(f.rgba), fw, fh),
      0,
      0
    );

    this.renderToCanvas(ws.canvas, srcCanvas, fw, fh);
  }
},

    startPlaybackLoop() {
      this.stopPlaybackLoop();
      const ws = this.workspace;
      if (!ws) return;
      if (ws.mode === 'video' && ws.videoEl) {
        const tick = () => {
          if (!ws.videoEl.paused) this.renderPreview();
          this.previewRaf = requestAnimationFrame(tick);
        };
        this.previewRaf = requestAnimationFrame(tick);
      } else if (ws.mode === 'gif' && ws.decodedFrames && ws.decodedFrames.length) {
        let last = performance.now();
        let frameIdx = ws.currentFrameIndex || 0;
        const tick = (now) => {
          if (!ws.isPlaying) { this.previewRaf = requestAnimationFrame(tick); return; }
          const f = ws.decodedFrames[frameIdx];
          const delayMs = Math.max(20, (f.delayCS || 4) * 10 / Math.max(0.25, this.state.speed || 1));
          if (now - last >= delayMs) {
            last = now;
            if (this.state.reverse) frameIdx--;
            else frameIdx++;
            if (frameIdx >= ws.decodedFrames.length) frameIdx = 0;
            if (frameIdx < 0) frameIdx = ws.decodedFrames.length - 1;
            ws.currentFrameIndex = frameIdx;
            ws.updateFrameBadge?.();
            this.renderPreview();
          }
          this.previewRaf = requestAnimationFrame(tick);
        };
        this.previewRaf = requestAnimationFrame(tick);
      }
    },

    stopPlaybackLoop() {
      if (this.previewRaf) cancelAnimationFrame(this.previewRaf);
      this.previewRaf = 0;
    },

    /**
     * Build final ordered frame list with speed/reverse/boomerang/frameOrder + edits applied.
     */
    async prepareFramesForExport(sourceFrames, srcW, srcH, fps, onProgress) {
      const st = this.state;
      let frames = sourceFrames.slice();

      // Frame order
      if (st.frameOrder && st.frameOrder.length === frames.length) {
        frames = st.frameOrder.map(i => frames[i]).filter(Boolean);
      }

      // Reverse / Boomerang
      if (st.reverse) {
        frames = frames.slice().reverse();
      } else if (st.boomerang) {
        const rev = frames.slice(0, -1).reverse();
        frames = frames.concat(rev);
      }

      // Transform every frame
      const transformed = [];
      const total = frames.length;
      for (let i = 0; i < total; i++) {
        const f = frames[i];
        const srcCanvas = document.createElement('canvas');
        srcCanvas.width = srcW;
        srcCanvas.height = srcH;
        srcCanvas.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(f.rgba), srcW, srcH), 0, 0);
        const out = this.transformRGBA(f.rgba, srcW, srcH);
        const speedFactor = Math.max(0.25, Number(st.speed) || 1);
        const baseDelay = f.delayCS || Math.round(100 / Math.max(1, fps));
        const adjustedDelay = Math.max(2, Math.round(baseDelay / speedFactor));

        transformed.push({
          index: i,
          rgba: out.rgba,
          width: out.width,
          height: out.height,
          delayCS: adjustedDelay
        });

        if (onProgress && (i % 5 === 0 || i === total - 1)) {
          onProgress({ percent: 15 + (i / total) * 35, message: `Applying edits ${i + 1}/${total}` });
        }
        await new Promise(r => setTimeout(r, 0));
      }

      return {
        frames: transformed,
        width: transformed[0]?.width || srcW,
        height: transformed[0]?.height || srcH
      };
    }
  };

  root.GifsLabEditorUI = EditorUI;
})(window);
