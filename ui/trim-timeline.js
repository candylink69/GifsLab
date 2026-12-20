(function (root) {
  const $ = id => document.getElementById(id);
  const Time = root.GifsLabTime;
  const C = root.GifsLabEngineConstants;

  /**
   * GifsLab Zoomable Frame-Accurate Trim Timeline
   * - Full video support (no 60s cap)
   * - Draggable selection box + left/right handles + playhead scrubber
   * - Pinch/zoom/slider + auto-zoom for short (1-2s) clips down to per-frame ticks
   * - Frame snapping + micro-step controls + loop preview
   */
  class TrimTimeline {
    constructor(container, options = {}) {
      this.container = typeof container === 'string' ? $(container) : container;
      this.options = options || {};
      this.fps = options.fps || 24;
      this.duration = options.duration || 0;
      this.startSec = options.startSec || 0;
      this.endSec = options.endSec || this.duration || 1;
      this.playhead = this.startSec;
      this.pxPerSec = 80;
      this.minPxPerSec = 12;
      this.maxPxPerSec = 1600;
      this.snapToFrames = true;
      this.loopPreviewActive = false;
      this.videoEl = options.videoEl || null;
      this.thumbs = new Map();
      this.thumbPending = new Set();
      this.thumbCanvas = null;
      this.thumbCtx = null;
      this._raf = 0;
      this._dragging = null;
      this._bound = false;
      this._destroyed = false;
    }

    mount() {
      if (!this.container) return this;
      this.container.innerHTML = `
        <div class="trim-tl-wrap" style="display:flex;flex-direction:column;gap:8px;user-select:none">
          <div class="trim-tl-readout" style="display:flex;flex-wrap:wrap;gap:8px;font-size:12px;color:#8b9bb4">
            <span>Start: <b data-tl-start style="color:#fff">00:00.000</b></span>
            <span>End: <b data-tl-end style="color:#fff">00:00.000</b></span>
            <span>Duration: <b data-tl-dur style="color:#7dd3fc">00:00.000</b></span>
            <span>Frames: <b data-tl-frames style="color:#fff">0</b></span>
            <span>FPS: <b data-tl-fps style="color:#fff">24</b></span>
          </div>

          <div class="trim-tl-viewport" data-tl-viewport style="position:relative;height:96px;background:#0b101a;border:1px solid #24324a;border-radius:10px;overflow:hidden;touch-action:none">
            <canvas data-tl-strip style="position:absolute;left:0;top:0;width:100%;height:100%;display:block"></canvas>
            <canvas data-tl-overlay style="position:absolute;left:0;top:0;width:100%;height:100%;display:block;pointer-events:none"></canvas>
            <div data-tl-playhead style="position:absolute;top:0;bottom:0;width:2px;background:#00d2ff;box-shadow:0 0 8px #00d2ff;pointer-events:none;left:0"></div>
          </div>

          <div data-tl-ticks style="position:relative;height:18px;font-size:10px;color:#8b9bb4;overflow:hidden"></div>

          <div class="trim-tl-controls" style="display:flex;flex-wrap:wrap;gap:6px;align-items:center">
            <button type="button" class="btn btn-secondary" data-tl-prev-frame style="padding:6px 8px;font-size:11px;width:auto;margin:0">⏮ Frame</button>
            <button type="button" class="btn btn-secondary" data-tl-next-frame style="padding:6px 8px;font-size:11px;width:auto;margin:0">Frame ⏭</button>
            <button type="button" class="btn btn-secondary" data-tl-m50 style="padding:6px 8px;font-size:11px;width:auto;margin:0">-50ms</button>
            <button type="button" class="btn btn-secondary" data-tl-p50 style="padding:6px 8px;font-size:11px;width:auto;margin:0">+50ms</button>
            <button type="button" class="btn btn-secondary" data-tl-loop style="padding:6px 10px;font-size:11px;width:auto;margin:0">🔁 Loop Preview</button>
            <label style="display:flex;align-items:center;gap:4px;font-size:11px;color:#cbd5e1;margin-left:auto">
              <input type="checkbox" data-tl-snap checked style="width:14px;height:14px;accent-color:#7b2ff7"> Frame Snap
            </label>
          </div>

          <div style="display:flex;align-items:center;gap:8px">
            <span style="font-size:11px;color:#8b9bb4">Zoom</span>
            <input type="range" data-tl-zoom min="0" max="100" value="30" style="flex:1">
            <button type="button" class="btn btn-secondary" data-tl-auto-zoom style="padding:5px 8px;font-size:11px;width:auto;margin:0">🔍 Auto Zoom</button>
            <span data-tl-zoom-label style="font-size:11px;color:#7dd3fc;min-width:58px;text-align:right">1.0x</span>
          </div>
        </div>
      `;

      this.els = {
        wrap: this.container.querySelector('.trim-tl-wrap'),
        viewport: this.container.querySelector('[data-tl-viewport]'),
        strip: this.container.querySelector('[data-tl-strip]'),
        overlay: this.container.querySelector('[data-tl-overlay]'),
        playhead: this.container.querySelector('[data-tl-playhead]'),
        ticks: this.container.querySelector('[data-tl-ticks]'),
        start: this.container.querySelector('[data-tl-start]'),
        end: this.container.querySelector('[data-tl-end]'),
        dur: this.container.querySelector('[data-tl-dur]'),
        frames: this.container.querySelector('[data-tl-frames]'),
        fps: this.container.querySelector('[data-tl-fps]'),
        zoom: this.container.querySelector('[data-tl-zoom]'),
        zoomLabel: this.container.querySelector('[data-tl-zoom-label]'),
        snap: this.container.querySelector('[data-tl-snap]'),
        loopBtn: this.container.querySelector('[data-tl-loop]'),
        autoZoomBtn: this.container.querySelector('[data-tl-auto-zoom]'),
        prevFrameBtn: this.container.querySelector('[data-tl-prev-frame]'),
        nextFrameBtn: this.container.querySelector('[data-tl-next-frame]'),
        m50Btn: this.container.querySelector('[data-tl-m50]'),
        p50Btn: this.container.querySelector('[data-tl-p50]')
      };

      this._initThumbCanvas();
      this._bindEvents();
      this._resizeObserver();
      this.resize();
      this.updateReadout();
      return this;
    }

    _initThumbCanvas() {
      const w = Math.max(160, Math.round((this.els.viewport?.clientWidth || 320) * (window.devicePixelRatio || 1)));
      const h = Math.round(96 * (window.devicePixelRatio || 1));
      if (!this.thumbCanvas) {
        this.thumbCanvas = document.createElement('canvas');
        this.thumbCanvas.width = w;
        this.thumbCanvas.height = h;
        this.thumbCtx = this.thumbCanvas.getContext('2d');
      }
    }

    _resizeObserver() {
      if (!this.els.viewport) return;
      if (window.ResizeObserver) {
        this._ro = new ResizeObserver(() => this.resize());
        this._ro.observe(this.els.viewport);
      } else {
        window.addEventListener('resize', this._onWinResize = () => this.resize());
      }
    }

    resize() {
      if (this._destroyed || !this.els.viewport) return;
      const rect = this.els.viewport.getBoundingClientRect();
      const dpr = window.devicePixelRatio || 1;
      const w = Math.max(120, rect.width), h = Math.max(64, rect.height);
      this.els.strip.width = Math.round(w * dpr);
      this.els.strip.height = Math.round(h * dpr);
      this.els.overlay.width = Math.round(w * dpr);
      this.els.overlay.height = Math.round(h * dpr);
      this.els.strip.getContext('2d').setTransform(dpr, 0, 0, dpr, 0, 0);
      this.els.overlay.getContext('2d').setTransform(dpr, 0, 0, dpr, 0, 0);
      this._vw = w; this._vh = h;
      this._drawAll();
    }

    _bindEvents() {
      if (this._bound) return;
      this._bound = true;
      const vp = this.els.viewport;
      const getX = (e) => {
        const r = vp.getBoundingClientRect();
        const cx = e.touches && e.touches[0] ? e.touches[0].clientX : e.clientX;
        return Math.max(0, Math.min(r.width, cx - r.left));
      };
      const getTimeAtX = (x) => {
        const visibleStart = this._visibleStart || 0;
        const t = visibleStart + x / this.pxPerSec;
        return Math.max(0, Math.min(this.duration || 1, t));
      };

      const onDown = (e) => {
        if (e.touches && e.touches.length === 2) {
          this._pinchStart = {
            dist: Math.hypot(
              e.touches[0].clientX - e.touches[1].clientX,
              e.touches[0].clientY - e.touches[1].clientY
            ),
            pxPerSec: this.pxPerSec
          };
          return;
        }
        const x = getX(e);
        const t = getTimeAtX(x);
        const startX = this._timeToX(this.startSec);
        const endX = this._timeToX(this.endSec);
        const handleHit = 12;

        if (Math.abs(x - startX) <= handleHit) this._dragging = 'start';
        else if (Math.abs(x - endX) <= handleHit) this._dragging = 'end';
        else if (x > startX && x < endX) this._dragging = 'move';
        else this._dragging = 'scrub';

        this._dragOrigin = {
          x,
          startSec: this.startSec,
          endSec: this.endSec,
          t
        };
        if (this._dragging === 'scrub') {
          this._setPlayhead(t);
          this._seekVideo(t);
        }
        vp.setPointerCapture?.(e.pointerId);
      };

      const onMove = (e) => {
        if (e.touches && e.touches.length === 2 && this._pinchStart) {
          const dist = Math.hypot(
            e.touches[0].clientX - e.touches[1].clientX,
            e.touches[0].clientY - e.touches[1].clientY
          );
          const ratio = dist / Math.max(1, this._pinchStart.dist);
          this.setPxPerSec(this._pinchStart.pxPerSec * ratio, true);
          e.preventDefault();
          return;
        }
        if (!this._dragging) return;
        const x = getX(e);
        const t = getTimeAtX(x);
        const frameDur = 1 / Math.max(1, this.fps);
        const snap = (val) => this.snapToFrames ? Math.round(val / frameDur) * frameDur : val;

        if (this._dragging === 'scrub') {
          const ts = Math.max(0, Math.min(this.duration || 0, t));
          this._setPlayhead(ts);
          this._seekVideo(ts);
        } else if (this._dragging === 'start') {
          let ns = snap(Math.min(t, this.endSec - frameDur));
          ns = Math.max(0, Math.min(this.duration, ns));
          this.startSec = ns;
          if (ns < this.playhead) this._setPlayhead(ns);
          this._maybeAutoZoom();
          this._emitChange();
        } else if (this._dragging === 'end') {
          let ne = snap(Math.max(t, this.startSec + frameDur));
          ne = Math.max(0, Math.min(this.duration, ne));
          this.endSec = ne;
          this._maybeAutoZoom();
          this._emitChange();
        } else if (this._dragging === 'move') {
          const dx = x - this._dragOrigin.x;
          const dt = dx / this.pxPerSec;
          const span = this._dragOrigin.endSec - this._dragOrigin.startSec;
          let ns = this._dragOrigin.startSec + dt;
          ns = Math.max(0, Math.min(Math.max(0, this.duration - span), ns));
          ns = snap(ns);
          this.startSec = Math.max(0, Math.min(this.duration - span, ns));
          this.endSec = Math.min(this.duration, this.startSec + span);
          this._emitChange();
        }
        this._drawAll();
      };

      const onUp = (e) => {
        if (this._dragging) {
          this._dragging = null;
          this._dragOrigin = null;
          this._emitChange();
        }
        this._pinchStart = null;
      };

      vp.addEventListener('pointerdown', onDown);
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
      window.addEventListener('pointercancel', onUp);
      vp.addEventListener('touchmove', (e) => { if (e.touches.length === 2) e.preventDefault(); }, { passive: false });

      vp.addEventListener('wheel', (e) => {
        if (e.ctrlKey || e.metaKey) {
          e.preventDefault();
          const factor = e.deltaY < 0 ? 1.15 : 0.87;
          this.setPxPerSec(this.pxPerSec * factor, true);
        }
      }, { passive: false });

      this.els.zoom?.addEventListener('input', () => {
        const v = parseFloat(this.els.zoom.value);
        const logMin = Math.log(this.minPxPerSec);
        const logMax = Math.log(this.maxPxPerSec);
        this.setPxPerSec(Math.exp(logMin + (v / 100) * (logMax - logMin)));
      });
      this.els.snap?.addEventListener('change', () => { this.snapToFrames = !!this.els.snap.checked; });
      this.els.loopBtn?.addEventListener('click', () => this.toggleLoopPreview());
      this.els.autoZoomBtn?.addEventListener('click', () => this.autoZoomToSelection());
      this.els.prevFrameBtn?.addEventListener('click', () => this.stepFrame(-1));
      this.els.nextFrameBtn?.addEventListener('click', () => this.stepFrame(1));
      this.els.m50Btn?.addEventListener('click', () => this.stepTime(-0.05));
      this.els.p50Btn?.addEventListener('click', () => this.stepTime(0.05));
    }

    _maybeAutoZoom() {
      const selDur = this.endSec - this.startSec;
      if (selDur <= 3.0 && this.pxPerSec < this.maxPxPerSec) {
        const vw = this._vw || 320;
        const desired = Math.min(this.maxPxPerSec, Math.max(this.pxPerSec, (vw * 0.85) / Math.max(0.15, selDur)));
        if (desired > this.pxPerSec * 1.05) this.setPxPerSec(desired);
      }
    }

    autoZoomToSelection() {
      const selDur = Math.max(0.05, this.endSec - this.startSec);
      const vw = this._vw || 320;
      const target = Math.min(this.maxPxPerSec, Math.max(this.minPxPerSec, (vw * 0.9) / selDur));
      this.setPxPerSec(target);
      this._centerOnSelection();
    }

    _centerOnSelection() {
      const selMid = (this.startSec + this.endSec) / 2;
      const half = ((this._vw || 320) / this.pxPerSec) / 2;
      this._visibleStart = Math.max(0, Math.min(Math.max(0, this.duration - half * 2), selMid - half));
      this._drawAll();
    }

    setPxPerSec(pxPerSec, keepSelectionVisible = false) {
      this.pxPerSec = Math.max(this.minPxPerSec, Math.min(this.maxPxPerSec, pxPerSec));
      if (keepSelectionVisible || true) {
        const selMid = (this.startSec + this.endSec) / 2;
        const half = ((this._vw || 320) / this.pxPerSec) / 2;
        if (this.pxPerSec * this.duration <= (this._vw || 320)) {
          this._visibleStart = 0;
        } else {
          this._visibleStart = Math.max(0, Math.min(Math.max(0, this.duration - half * 2), selMid - half));
        }
      }
      if (this.els.zoom) {
        const logMin = Math.log(this.minPxPerSec), logMax = Math.log(this.maxPxPerSec);
        const norm = (Math.log(this.pxPerSec) - logMin) / (logMax - logMin);
        this.els.zoom.value = Math.max(0, Math.min(100, Math.round(norm * 100)));
      }
      if (this.els.zoomLabel) {
        this.els.zoomLabel.textContent = (this.pxPerSec / 80).toFixed(1) + 'x';
      }
      this._drawAll();
    }

    _timeToX(t) {
      return (t - (this._visibleStart || 0)) * this.pxPerSec;
    }

    _xToTime(x) {
      return (this._visibleStart || 0) + x / this.pxPerSec;
    }

    _setPlayhead(t) {
      this.playhead = Math.max(0, Math.min(this.duration || 0, t));
      this._drawPlayhead();
    }

    _seekVideo(t) {
      if (this.videoEl && isFinite(t)) {
        try { this.videoEl.currentTime = Math.min(Math.max(0, this.duration - 0.001), t); } catch (e) {}
      }
      if (this.options.onScrub) {
        try { this.options.onScrub(this.playhead); } catch (e) {}
      }
    }

    stepFrame(dir) {
      const fd = 1 / Math.max(1, this.fps);
      const t = Math.max(0, Math.min(this.duration || 0, this.playhead + dir * fd));
      this._setPlayhead(t);
      this._seekVideo(t);
    }

    stepTime(deltaSec) {
      const t = Math.max(0, Math.min(this.duration || 0, this.playhead + deltaSec));
      this._setPlayhead(t);
      this._seekVideo(t);
    }

    toggleLoopPreview() {
      this.loopPreviewActive = !this.loopPreviewActive;
      if (this.els.loopBtn) {
        this.els.loopBtn.textContent = this.loopPreviewActive ? '⏹ Stop Loop' : '🔁 Loop Preview';
      }
      if (this.videoEl) {
        if (this.loopPreviewActive) {
          this.videoEl.currentTime = this.startSec;
          this.videoEl.play().catch(() => {});
          this._startLoopMonitor();
        } else {
          this.videoEl.pause();
          this._stopLoopMonitor();
        }
      } else if (this.options.onLoopPreview) {
        this.options.onLoopPreview(this.loopPreviewActive, this.startSec, this.endSec);
      }
    }

    _startLoopMonitor() {
      this._stopLoopMonitor();
      const check = () => {
        if (!this.loopPreviewActive || !this.videoEl) return;
        if (this.videoEl.currentTime >= this.endSec - 0.02 || this.videoEl.currentTime < this.startSec - 0.1) {
          this.videoEl.currentTime = this.startSec;
        }
        this._setPlayhead(this.videoEl.currentTime);
        this._raf = requestAnimationFrame(check);
      };
      this._raf = requestAnimationFrame(check);
    }

    _stopLoopMonitor() {
      if (this._raf) cancelAnimationFrame(this._raf);
      this._raf = 0;
    }

    setDuration(durationSec, fps) {
      this.duration = Math.max(0.001, Number(durationSec) || 1);
      if (fps) this.fps = Math.max(1, Number(fps));
      if (this.startSec > this.duration) this.startSec = 0;
      if (this.endSec > this.duration || this.endSec <= this.startSec) {
        this.endSec = Math.min(this.duration, Math.max(this.startSec + 0.5, this.duration));
      }
      this.playhead = Math.max(0, Math.min(this.duration, this.playhead || this.startSec));
      if (this.duration * this.pxPerSec > (this._vw || 320) * 2) {
        this.autoZoomToSelection();
      } else {
        this._visibleStart = 0;
      }
      this.updateReadout();
      this._drawAll();
    }

    setRange(startSec, endSec) {
      this.startSec = Math.max(0, Math.min(this.duration, Number(startSec) || 0));
      this.endSec = Math.max(this.startSec, Math.min(this.duration, Number(endSec) || this.duration));
      this.playhead = this.startSec;
      this.updateReadout();
      this._drawAll();
      this._emitChange();
    }

    getRange() {
      const dur = Math.max(0, this.endSec - this.startSec);
      const frameDur = 1 / Math.max(1, this.fps);
      return {
        startSec: this.startSec,
        endSec: this.endSec,
        durationSec: dur,
        frameStart: Math.round(this.startSec * this.fps),
        frameEnd: Math.round(this.endSec * this.fps),
        frameCount: Math.max(1, Math.round(dur * this.fps)),
        fps: this.fps,
        frameDur
      };
    }

    _emitChange() {
      this.updateReadout();
      const r = this.getRange();
      if (this.options.onChange) {
        try { this.options.onChange(r); } catch (e) {}
      }
    }

    updateReadout() {
      if (!this.els) return;
      const dur = Math.max(0, this.endSec - this.startSec);
      const frames = Math.max(1, Math.round(dur * this.fps));
      const fmt = Time ? Time.fmtTimePrecise : (s) => s.toFixed(3);
      if (this.els.start) this.els.start.textContent = fmt(this.startSec);
      if (this.els.end) this.els.end.textContent = fmt(this.endSec);
      if (this.els.dur) this.els.dur.textContent = fmt(dur);
      if (this.els.frames) this.els.frames.textContent = String(frames);
      if (this.els.fps) this.els.fps.textContent = String(Math.round(this.fps));
    }

    async _requestThumb(timeSec) {
      if (!this.videoEl || !this.thumbCanvas) return;
      const bucket = Math.round(timeSec * 4) / 4;
      const key = bucket.toFixed(2);
      if (this.thumbs.has(key) || this.thumbPending.has(key)) return;
      this.thumbPending.add(key);
      try {
        const v = this.videoEl;
        const oldTime = v.currentTime;
        const wasPaused = v.paused;
        await new Promise((res) => {
          const onSeek = () => { v.removeEventListener('seeked', onSeek); res(); };
          v.addEventListener('seeked', onSeek);
          try { v.currentTime = Math.min(Math.max(0, bucket), Math.max(0, this.duration - 0.02)); } catch (e) { res(); }
          setTimeout(res, 260);
        });
        this._initThumbCanvas();
     const tc = this.thumbCanvas;
        const tw = 120, th = Math.round(120 * (this._vh || 96) / Math.max(1, this._vw || 320));
        tc.width = 120; tc.height = Math.max(40, Math.round(120 * ((this._vh || 96) / Math.max(80, this._vw || 320))));
        const tctx = tc.getContext('2d');
        tctx.drawImage(v, 0, 0, tc.width, tc.height);
        this.thumbs.set(key, tc.toDataURL('image/jpeg', 0.65));
        if (!wasPaused && this.loopPreviewActive) v.play().catch(() => {});
        else { try { v.currentTime = oldTime; } catch (e) {} }
      } catch (e) {}
      this.thumbPending.delete(key);
      this._drawAll();
    }

    _drawAll() {
      if (!this.els || this._destroyed) return;
      this._drawStrip();
      this._drawOverlay();
      this._drawTicks();
      this._drawPlayhead();
    }

    _drawStrip() {
      const ctx = this.els.strip.getContext('2d');
      const w = this._vw || 320, h = this._vh || 96;
      ctx.clearRect(0, 0, w, h);
      ctx.fillStyle = '#0b101a';
      ctx.fillRect(0, 0, w, h);

      const visStart = this._visibleStart || 0;
      const visEnd = visStart + w / this.pxPerSec;
      const stepSec = Math.max(0.25, Math.round((120 / this.pxPerSec) * 4) / 4);

      for (let t = Math.floor(visStart / stepSec) * stepSec; t <= visEnd + stepSec; t += stepSec) {
        if (t < 0 || t > this.duration) continue;
        const x = this._timeToX(t);
        const key = (Math.round(t * 4) / 4).toFixed(2);
        const dataUrl = this.thumbs.get(key);
        if (dataUrl && this._imgCache?.[key]) {
          const img = this._imgCache[key];
          if (img.complete) {
            const dw = Math.max(24, stepSec * this.pxPerSec);
            ctx.drawImage(img, x, 0, dw, h);
            ctx.strokeStyle = '#1c2740';
            ctx.strokeRect(x, 0, dw, h);
          }
        } else if (dataUrl) {
          const img = new Image();
          img.onload = () => { this._imgCache = this._imgCache || {}; this._imgCache[key] = img; this._drawStrip(); };
          img.src = dataUrl;
        } else {
          this._requestThumb(t);
          const dw = Math.max(24, stepSec * this.pxPerSec);
          ctx.fillStyle = '#101827';
          ctx.fillRect(x, 0, dw, h);
          ctx.strokeStyle = '#1a2438';
          ctx.strokeRect(x, 0, dw, h);
        }
      }
    }

    _drawOverlay() {
      const ctx = this.els.overlay.getContext('2d');
      const w = this._vw || 320, h = this._vh || 96;
      ctx.clearRect(0, 0, w, h);

      const sx = Math.max(0, this._timeToX(this.startSec));
      const ex = Math.min(w, this._timeToX(this.endSec));
      const selW = Math.max(8, ex - sx);

      // Dim outside selection
      ctx.fillStyle = 'rgba(5,8,15,0.68)';
      ctx.fillRect(0, 0, sx, h);
      ctx.fillRect(ex, 0, Math.max(0, w - ex), h);

      // Selection box
      ctx.fillStyle = 'rgba(123,47,247,0.16)';
      ctx.fillRect(sx, 0, selW, h);
      ctx.strokeStyle = '#ff2a85';
      ctx.lineWidth = 2;
      ctx.strokeRect(sx + 1, 1, Math.max(2, selW - 2), h - 2);

      // Handles
      ctx.fillStyle = '#7b2ff7';
      ctx.fillRect(sx, 0, 8, h);
      ctx.fillRect(ex - 8, 0, 8, h);
      ctx.fillStyle = '#fff';
      ctx.font = 'bold 12px sans-serif';
      ctx.fillText('‹', sx + 1, h / 2 + 4);
      ctx.fillText('›', ex - 7, h / 2 + 4);
    }

    _drawTicks() {
      if (!this.els.ticks) return;
      const w = this._vw || 320;
      const visStart = this._visibleStart || 0;
      const visEnd = visStart + w / this.pxPerSec;
      const frameDur = 1 / Math.max(1, this.fps);
      const pxPerFrame = frameDur * this.pxPerSec;

      let step, showFrames = false;
      if (pxPerFrame >= 7) { step = frameDur; showFrames = true; }
      else if (pxPerFrame * 5 >= 14) { step = frameDur * 5; }
      else if (pxPerFrame * 10 >= 10) { step = 0.1; }
      else if (this.pxPerSec * 0.5 >= 14) { step = 0.5; }
      else if (this.pxPerSec >= 20) { step = 1; }
      else { step = Math.max(1, Math.round((40 / this.pxPerSec))); }

      const parts = [];
      const fmt = Time ? Time.fmtTimePrecise : (s) => s.toFixed(2);
      for (let t = Math.floor(visStart / step) * step; t <= visEnd + step; t += step) {
        if (t < 0 || t > this.duration) continue;
        const x = Math.round(this._timeToX(t));
        const label = showFrames
          ? 'f' + Math.round(t * this.fps)
          : (step < 1 ? (Math.round(t * 100) / 100).toFixed(1) + 's' : Time ? Time.fmtTime(t) : Math.round(t) + 's');
        parts.push(`<span style="position:absolute;left:${x}px;top:2px;transform:translateX(-50%);white-space:nowrap">${label}</span>`);
        parts.push(`<span style="position:absolute;left:${x}px;top:0;width:1px;height:5px;background:#3b4d6e"></span>`);
      }
      this.els.ticks.innerHTML = parts.join('');
    }

    _drawPlayhead() {
      if (!this.els.playhead) return;
      const x = this._timeToX(this.playhead);
      const w = this._vw || 320;
      if (x < -10 || x > w + 10) {
        this.els.playhead.style.opacity = '0';
      } else {
        this.els.playhead.style.opacity = '1';
        this.els.playhead.style.left = Math.round(x) + 'px';
      }
    }

    destroy() {
      this._destroyed = true;
      this._stopLoopMonitor();
      if (this._ro) this._ro.disconnect();
      if (this._onWinResize) window.removeEventListener('resize', this._onWinResize);
      if (this.videoEl && this.loopPreviewActive) {
        try { this.videoEl.pause(); } catch (e) {}
      }
    }
  }

  root.GifsLabTrimTimeline = TrimTimeline;
})(window);
