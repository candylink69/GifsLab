(function (root) {
  const Color = root.GifsLabColor;

  const EditorUI = {
    state: null,
    undoStack: [],
    redoStack: [],
    maxHistory: 30,
    previewRaf: 0,
    uiMode: 'crop', // 'crop' | 'panzoom'
    selectedOverlayId: null,
    selectedRedactId: null,

    defaultEditState() {
      return {
        crop: { x: 0, y: 0, w: 1, h: 1 },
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
        overlays: [],
        redactions: [],
        frameOrder: null,
        background: '#000000'
      };
    },

    init(workspace) {
      this.workspace = workspace;
      if (!this.state) this.state = this.defaultEditState();
      this.undoStack = [JSON.stringify(this.state)];
      this.redoStack = [];
      return this;
    },

    resetForNewMedia() {
      this.state = this.defaultEditState();
      this.undoStack = [JSON.stringify(this.state)];
      this.redoStack = [];
      this.uiMode = 'crop';
      this.selectedOverlayId = null;
      this.selectedRedactId = null;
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
      this.workspace?.refreshInteractiveLayer?.();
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
      this.workspace?.refreshInteractiveLayer?.();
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

    _getFullDims(srcW, srcH) {
      let cw = srcW, ch = srcH;
      if (this.state.rotate === 90 || this.state.rotate === 270) {
        [cw, ch] = [ch, cw];
      }
      return { width: cw, height: ch };
    },

    isCropEditing() {
      return this.workspace &&
        this.workspace.mode === 'video' || this.workspace?.mode === 'gif'
        ? (this.workspace.activeTab === 'transform' && this.uiMode === 'crop' && !this.workspace.playing)
        : false;
    },

    renderToCanvas(targetCanvas, source, srcW, srcH, options = {}) {
      if (!targetCanvas || !source || !srcW || !srcH) return;
      const st = this.state || this.defaultEditState();
      const forceUncropped = !!options.forceUncropped;
      const previewMaxSide = options.maxSide || 960;

      let outW, outH;
      if (forceUncropped) {
        const full = this._getFullDims(srcW, srcH);
        outW = full.width;
        outH = full.height;
      } else {
        const out = this.getOutputDimensions(srcW, srcH);
        outW = out.width;
        outH = out.height;
      }

      // Scale down intrinsic canvas resolution for smooth live preview
      const scale = Math.min(1, previewMaxSide / Math.max(outW, outH));
      const cw = Math.max(2, Math.round(outW * scale));
      const ch = Math.max(2, Math.round(outH * scale));

      targetCanvas.width = cw;
      targetCanvas.height = ch;

      const ctx = targetCanvas.getContext('2d');
      ctx.save();
      ctx.clearRect(0, 0, cw, ch);
      ctx.fillStyle = st.background || '#000000';
      ctx.fillRect(0, 0, cw, ch);

      ctx.translate(cw / 2, ch / 2);
      ctx.rotate((st.rotate || 0) * Math.PI / 180);
      if (st.flipH) ctx.scale(-1, 1);
      if (st.flipV) ctx.scale(1, -1);

      const zoom = Math.max(1, Math.min(4, Number(st.zoom) || 1));
      ctx.scale(zoom, zoom);

      ctx.filter = this._buildFilterString(st.filters);

      if (forceUncropped) {
        const drawW = srcW * scale;
        const drawH = srcH * scale;
        const panX = (st.panX || 0) * drawW;
        const panY = (st.panY || 0) * drawH;
        ctx.drawImage(source, 0, 0, srcW, srcH, -drawW / 2 + panX, -drawH / 2 + panY, drawW, drawH);
      } else {
        const crop = st.crop || { x: 0, y: 0, w: 1, h: 1 };
        const sx = Math.max(0, Math.round(srcW * crop.x));
        const sy = Math.max(0, Math.round(srcH * crop.y));
        const sw = Math.max(2, Math.round(srcW * crop.w));
        const sh = Math.max(2, Math.round(srcH * crop.h));

        const drawW = sw * scale;
        const drawH = sh * scale;
        const panX = (st.panX || 0) * drawW;
        const panY = (st.panY || 0) * drawH;

        ctx.drawImage(source, sx, sy, sw, sh, -drawW / 2 + panX, -drawH / 2 + panY, drawW, drawH);
      }

      ctx.filter = 'none';
      ctx.restore();

      if (!forceUncropped) {
        this._drawOverlays(ctx, cw, ch, st.overlays);
        this._drawRedactions(ctx, cw, ch, st.redactions);
      }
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
          const block = Math.max(4, Math.round(Math.min(rw, rh) / 8));
          const tmp = document.createElement('canvas');
          const tw = Math.max(1, Math.floor(rw / block));
          const th = Math.max(1, Math.floor(rh / block));
          tmp.width = tw;
          tmp.height = th;
          tmp.getContext('2d').drawImage(ctx.canvas, rx, ry, rw, rh, 0, 0, tw, th);
          ctx.imageSmoothingEnabled = false;
          ctx.drawImage(tmp, 0, 0, tw, th, rx, ry, rw, rh);
          ctx.imageSmoothingEnabled = true;
        }
        ctx.restore();
      }
    },

    renderPreview(options = {}) {
      const ws = this.workspace;
      if (!ws || !ws.canvas) return;

      const forceUncropped = !!options.forceUncropped ||
        (ws.activeTab === 'transform' && this.uiMode === 'crop' && !ws.playing);

      if (ws.mode === 'video' && ws.videoEl) {
        const w = ws.media?.width || ws.videoEl.videoWidth || 0;
        const h = ws.media?.height || ws.videoEl.videoHeight || 0;
        if (w && h) {
          this.renderToCanvas(ws.canvas, ws.videoEl, w, h, { forceUncropped });
        }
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

        this.renderToCanvas(ws.canvas, srcCanvas, fw, fh, { forceUncropped });
      }
    },

    transformRGBA(rgba, srcW, srcH) {
      const st = this.state || this.defaultEditState();
      const { width, height } = this.getOutputDimensions(srcW, srcH);

      const srcCanvas = document.createElement('canvas');
      srcCanvas.width = srcW;
      srcCanvas.height = srcH;
      srcCanvas.getContext('2d').putImageData(
        new ImageData(new Uint8ClampedArray(rgba), srcW, srcH),
        0,
        0
      );

      const outCanvas = document.createElement('canvas');
      this.renderToCanvas(outCanvas, srcCanvas, srcW, srcH, { forceUncropped: false, maxSide: 4096 });

      // Ensure output canvas matches full output dims if preview scaling occurred
      const finalW = outCanvas.width;
      const finalH = outCanvas.height;
      const outCtx = outCanvas.getContext('2d', { willReadFrequently: true });
      const id = outCtx.getImageData(0, 0, finalW, finalH);

      return {
        rgba: new Uint8ClampedArray(id.data),
        width: finalW,
        height: finalH
      };
    },

    async prepareFramesForExport(sourceFrames, srcW, srcH, fps, onProgress) {
      const st = this.state;
      let frames = sourceFrames.slice();

      if (st.frameOrder && st.frameOrder.length) {
        frames = st.frameOrder.map(i => sourceFrames[i]).filter(Boolean);
      }

      if (st.reverse) {
        frames = frames.slice().reverse();
      } else if (st.boomerang) {
        const rev = frames.slice(0, -1).reverse();
        frames = frames.concat(rev);
      }

      const transformed = [];
      const total = frames.length;
      const speedFactor = Math.max(0.25, Number(st.speed) || 1);

      for (let i = 0; i < total; i++) {
        const f = frames[i];
        const out = this.transformRGBA(f.rgba, srcW, srcH);
        const baseDelay = f.delayCS || Math.round(100 / Math.max(1, fps));
        const adjustedDelay = Math.max(2, Math.round(baseDelay / speedFactor));

        transformed.push({
          index: i,
          rgba: out.rgba,
          width: out.width,
          height: out.height,
          delayCS: adjustedDelay
        });

        if (onProgress && (i % 3 === 0 || i === total - 1)) {
          onProgress({
            percent: 15 + (i / total) * 35,
            message: `Applying live edits ${i + 1}/${total}`
          });
        }
        await new Promise(r => setTimeout(r, 0));
      }

      return {
        frames: transformed,
        width: transformed[0]?.width || srcW,
        height: transformed[0]?.height || srcH
      };
    },

    stopPlaybackLoop() {
      if (this.previewRaf) cancelAnimationFrame(this.previewRaf);
      this.previewRaf = 0;
    }
  };

  root.GifsLabEditorUI = EditorUI;
})(window);
