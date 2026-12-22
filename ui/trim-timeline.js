(function (root) {
  const $ = id => document.getElementById(id);
  const Time = root.GifsLabTime;
  const C = root.GifsLabEngineConstants;

  class TrimTimeline {
    constructor(container, options = {}) {
      this.container = typeof container === 'string' ? $(container) : container;
      this.options = options || {};
      this.fps = Math.max(1, Number(options.fps) || 24);
      this.duration = Math.max(0.05, Number(options.duration) || 1);
      this.startSec = Math.max(0, Number(options.startSec) || 0);
      this.endSec = Math.min(this.duration, Math.max(this.startSec + 0.05, Number(options.endSec) || Math.min(2, this.duration)));
      this.playhead = this.startSec;

      this.pxPerSec = 60;
      this.viewportWidth = 320;
      this.snapToFrames = true;
      this.loopPreviewActive = false;
      this.isPlaying = false;

      this.videoEl = options.videoEl || null;
      this.thumbVideo = null;
      this.thumbs = new Map();
      this._thumbQueue = [];
      this._extracting = false;
      this._dragging = null;
      this._dragInfo = null;
      this._bound = false;
      this._destroyed = false;
      this._raf = 0;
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

          <div class="trim-tl-viewport" data-tl-viewport style="position:relative;height:96px;background:#0b101a;border:1px solid #24324a;border-radius:10px;overflow:hidden">
            <div data-tl-scroll style="position:absolute;inset:0;overflow-x:auto;overflow-y:hidden;-webkit-overflow-scrolling:touch;touch-action:pan-x;scrollbar-width:thin">
              <div data-tl-track style="position:relative;height:100%;min-width:100%">
                <canvas data-tl-strip style="position:sticky;left:0;top:0;height:100%;display:block;pointer-events:none;z-index:1"></canvas>
                <div data-tl-sel-box style="position:absolute;top:0;bottom:0;background:rgba(123,47,247,0.18);border-top:2px solid #ff2a85;border-bottom:2px solid #ff2a85;box-sizing:border-box;pointer-events:auto;touch-action:none;cursor:grab;z-index:2">
                  <div data-tl-handle="start" style="position:absolute;left:-12px;top:0;bottom:0;width:24px;background:rgba(123,47,247,0.85);border-radius:4px;display:flex;align-items:center;justify-content:center;color:#fff;font-weight:800;pointer-events:auto;touch-action:none;z-index:4">‹</div>
                  <div data-tl-handle="end" style="position:absolute;right:-12px;top:0;bottom:0;width:24px;background:rgba(123,47,247,0.85);border-radius:4px;display:flex;align-items:center;justify-content:center;color:#fff;font-weight:800;pointer-events:auto;touch-action:none;z-index:4">›</div>
                </div>
                <div data-tl-playhead style="position:absolute;top:0;bottom:0;width:2px;background:#00d2ff;box-shadow:0 0 8px #00d2ff;pointer-events:none;z-index:5;left:0"></div>
              </div>
            </div>
          </div>

          <div data-tl-ticks style="position:relative;height:18px;font-size:10px;color:#8b9bb4;overflow:hidden"></div>

          <div style="display:flex;align-items:center;gap:8px">
            <span style="font-size:11px;color:#8b9bb4;white-space:nowrap">Scroll</span>
            <input type="range" data-tl-pan min="0" max="1000" value="0" style="flex:1">
            <button type="button" class="mini-btn" data-tl-center-sel style="padding:5px 8px;font-size:11px;white-space:nowrap">📍 Center Sel</button>
          </div>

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
            <input type="range" data-tl-zoom min="0" max="100" value="40" style="flex:1">
            <button type="button" class="btn btn-secondary" data-tl-auto-zoom style="padding:5px 8px;font-size:11px;width:auto;margin:0">🔍 Auto Zoom</button>
            <button type="button" class="btn btn-secondary" data-tl-fit-all style="padding:5px 8px;font-size:11px;width:auto;margin:0">⤢ Fit All</button>
            <span data-tl-zoom-label style="font-size:11px;color:#7dd3fc;min-width:64px;text-align:right">—</span>
          </div>
        </div>
      `;

      this.els = {
        wrap: this.container.querySelector('.trim-tl-wrap'),
        viewport: this.container.querySelector('[data-tl-viewport]'),
        scroller: this.container.querySelector('[data-tl-scroll]'),
        track: this.container.querySelector('[data-tl-track]'),
        strip: this.container.querySelector('[data-tl-strip]'),
        selBox: this.container.querySelector('[data-tl-sel-box]'),
        handleStart: this.container.querySelector('[data-tl-handle="start"]'),
        handleEnd: this.container.querySelector('[data-tl-handle="end"]'),
        playhead: this.container.querySelector('[data-tl-playhead]'),
        ticks: this.container.querySelector('[data-tl-ticks]'),
        pan: this.container.querySelector('[data-tl-pan]'),
        centerSelBtn: this.container.querySelector('[data-tl-center-sel]'),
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
        fitAllBtn: this.container.querySelector('[data-tl-fit-all]'),
        prevFrameBtn: this.container.querySelector('[data-tl-prev-frame]'),
        nextFrameBtn: this.container.querySelector('[data-tl-next-frame]'),
        m50Btn: this.container.querySelector('[data-tl-m50]'),
        p50Btn: this.container.querySelector('[data-tl-p50]')
      };

      this._bindEvents();
      this._initThumbVideo();
      if (window.ResizeObserver && this.els.viewport) {
        this._ro = new ResizeObserver(() => this.resize());
        this._ro.observe(this.els.viewport);
      } else {
        this._onWinResize = () => this.resize();
        window.addEventListener('resize', this._onWinResize);
      }

      this.resize();
      this._applyLayout();
      return this;
    }

    _initThumbVideo() {
      if (!this.videoEl) return;
      const src = this.videoEl.currentSrc || this.videoEl.src;
      if (!src) return;

      this.thumbVideo = document.createElement('video');
      this.thumbVideo.muted = true;
      this.thumbVideo.playsInline = true;
      this.thumbVideo.preload = 'auto';
      this.thumbVideo.src = src;
      this.thumbVideo.style.display = 'none';
      this.thumbVideo.onloadeddata = () => {
        this._processThumbQueue();
      };
    }

    _minPxPerSec() {
      return Math.max(0.02, (this.viewportWidth || 320) / Math.max(0.1, this.duration));
    }

    _maxPxPerSec() {
      return 600;
    }

    resize() {
      if (this._destroyed || !this.els.viewport) return;
      const rect = this.els.viewport.getBoundingClientRect();
      this.viewportWidth = Math.max(120, rect.width);
      const dpr = window.devicePixelRatio || 1;
      this.els.strip.width = Math.round(this.viewportWidth * dpr);
      this.els.strip.height = Math.round(96 * dpr);
      this.els.strip.style.width = this.viewportWidth + 'px';
      const ctx = this.els.strip.getContext('2d');
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      const oldPx = this.pxPerSec || this._minPxPerSec();
      if (this.pxPerSec < this._minPxPerSec()) {
        this.pxPerSec = this._minPxPerSec();
      }
      this._applyLayout();
      this._updateZoomUI();
      this._drawStrip();
      this._drawTicks();
    }

    _totalTrackWidth() {
      return Math.max(this.viewportWidth, this.duration * this.pxPerSec);
    }

    _applyLayout() {
      if (!this.els.track) return;
      const totalW = this._totalTrackWidth();
      this.els.track.style.width = totalW + 'px';

      const sx = this.startSec * this.pxPerSec;
      const ex = this.endSec * this.pxPerSec;
      const sw = Math.max(2, ex - sx);
      this.els.selBox.style.left = sx + 'px';
      this.els.selBox.style.width = sw + 'px';
      if (sw < 48) {
        const startLeft = Math.max(-24, -sx);
        this.els.handleStart.style.left = startLeft + 'px';
        this.els.handleEnd.style.right = 'auto';
        this.els.handleEnd.style.left = Math.max(sw, startLeft + 24) + 'px';
      } else {
        this.els.handleStart.style.left = '-12px';
        this.els.handleEnd.style.left = 'auto';
        this.els.handleEnd.style.right = '-12px';
      }

      this.els.playhead.style.left = (this.playhead * this.pxPerSec) + 'px';
      this._syncPanSlider();
      this.updateReadout();
    }

    _syncPanSlider() {
      if (!this.els.pan || !this.els.scroller) return;
      const maxScroll = Math.max(1, this.els.scroller.scrollWidth - this.els.scroller.clientWidth);
      const centerTime = (this.els.scroller.scrollLeft + this.viewportWidth / 2) / this.pxPerSec;
      const norm = Math.max(0, Math.min(1000, Math.round((centerTime / Math.max(0.001, this.duration)) * 1000)));
      if (document.activeElement !== this.els.pan) {
        this.els.pan.value = String(norm);
      }
    }

    _bindEvents() {
      if (this._bound) return;
      this._bound = true;

      const scroller = this.els.scroller;
      scroller.addEventListener('scroll', () => {
        this._drawStrip();
        this._drawTicks();
        this._syncPanSlider();
        this._queueVisibleThumbs();
      }, { passive: true });

      // Pan slider = easy scroll anywhere in 37-min video
      this.els.pan?.addEventListener('input', () => {
        const norm = parseFloat(this.els.pan.value) / 1000;
        const targetTime = Math.max(0, Math.min(this.duration, norm * this.duration));
        this.scrollToTime(targetTime, true);
        this._setPlayheadInternal(targetTime);
        if (this.options.onScrub) this.options.onScrub(targetTime);
      });

      this.els.centerSelBtn?.addEventListener('click', () => {
        this._moveSelectionTo(this.playhead);
      });

      // Handles & selection move
      const startDrag = (mode, e) => {
        if (e.button != null && e.button !== 0) return;
        e.preventDefault();
        e.stopPropagation();
        this._dragging = mode;
        this._dragInfo = {
          clientX: e.clientX,
          startSec: this.startSec,
          endSec: this.endSec
        };
        const target = e.currentTarget;
        try { target.setPointerCapture(e.pointerId); } catch (err) {}
      };

      this.els.handleStart?.addEventListener('pointerdown', (e) => startDrag('start', e));
      this.els.handleEnd?.addEventListener('pointerdown', (e) => startDrag('end', e));
      this.els.selBox?.addEventListener('pointerdown', (e) => {
        if (e.target === this.els.handleStart || e.target === this.els.handleEnd) return;
        startDrag('move', e);
      });

      const onPointerMove = (e) => {
        if (!this._dragging || !this._dragInfo) return;
        const dx = e.clientX - this._dragInfo.clientX;
        const dt = dx / this.pxPerSec;
        const frameDur = 1 / Math.max(1, this.fps);
        const snap = (v) => this.snapToFrames ? Math.round(v / frameDur) * frameDur : v;

        if (this._dragging === 'start') {
          let ns = snap(this._dragInfo.startSec + dt);
          ns = Math.max(0, Math.min(this.endSec - Math.min(0.04, frameDur), ns));
          this.startSec = ns;
          if (this.playhead < ns) this._setPlayheadInternal(ns);
          if (this.options.onScrub) this.options.onScrub(ns);
        } else if (this._dragging === 'end') {
          let ne = snap(this._dragInfo.endSec + dt);
          ne = Math.max(this.startSec + Math.min(0.04, frameDur), Math.min(this.duration, ne));
          this.endSec = ne;
          if (this.options.onScrub) this.options.onScrub(ne);
        } else if (this._dragging === 'move') {
          const span = this._dragInfo.endSec - this._dragInfo.startSec;
          let ns = snap(this._dragInfo.startSec + dt);
          ns = Math.max(0, Math.min(this.duration - span, ns));
          this.startSec = ns;
          this.endSec = Math.min(this.duration, ns + span);
          if (this.options.onScrub) this.options.onScrub(this.startSec);
        }

        this._applyLayout();
        this._drawStrip();
        this._drawTicks();
        this._emitChange();
      };

      const onPointerUp = () => {
        if (this._dragging) {
          this._dragging = null;
          this._dragInfo = null;
          this._emitChange();
        }
      };

      window.addEventListener('pointermove', onPointerMove);
      window.addEventListener('pointerup', onPointerUp);
      window.addEventListener('pointercancel', onPointerUp);

      // Tap on track background to move playhead (when not dragging)
      let downX = 0, downY = 0, downTime = 0;
      scroller.addEventListener('pointerdown', (e) => {
        if (e.target.closest('[data-tl-sel-box]') || e.target.closest('[data-tl-handle]')) return;
        downX = e.clientX; downY = e.clientY; downTime = Date.now();
      });
      scroller.addEventListener('pointerup', (e) => {
        if (e.target.closest('[data-tl-sel-box]') || e.target.closest('[data-tl-handle]')) return;
        const moved = Math.hypot(e.clientX - downX, e.clientY - downY);
        if (moved > 8 || Date.now() - downTime > 400) return;
        const rect = scroller.getBoundingClientRect();
        const x = e.clientX - rect.left + scroller.scrollLeft;
        const t = Math.max(0, Math.min(this.duration, x / this.pxPerSec));
        this._setPlayheadInternal(t);
        if (this.options.onScrub) this.options.onScrub(t);
      });

      this.els.zoom?.addEventListener('input', () => {
        const v = parseFloat(this.els.zoom.value);
        const minP = this._minPxPerSec();
        const maxP = this._maxPxPerSec();
        const px = Math.exp(Math.log(minP) + (v / 100) * (Math.log(maxP) - Math.log(minP)));
        this.setPxPerSec(px);
      });

      this.els.snap?.addEventListener('change', () => {
        this.snapToFrames = !!this.els.snap.checked;
      });

      this.els.loopBtn?.addEventListener('click', () => this.toggleLoopPreview());
      this.els.autoZoomBtn?.addEventListener('click', () => this.autoZoomToSelection());
      this.els.fitAllBtn?.addEventListener('click', () => this.fitAll());
      this.els.prevFrameBtn?.addEventListener('click', () => this.stepFrame(-1));
      this.els.nextFrameBtn?.addEventListener('click', () => this.stepFrame(1));
      this.els.m50Btn?.addEventListener('click', () => this.stepTime(-0.05));
      this.els.p50Btn?.addEventListener('click', () => this.stepTime(0.05));
    }

    _queueVisibleThumbs() {
      if (!this.thumbVideo || this._destroyed) return;
      const scrollLeft = this.els.scroller.scrollLeft;
      const visStart = scrollLeft / this.pxPerSec;
      const visEnd = (scrollLeft + this.viewportWidth) / this.pxPerSec;
      const span = Math.max(0.1, visEnd - visStart);

      // Aim for ~4-7 thumbs visible
      let step = span / 5;
      // round step nicely
      if (step >= 60) step = Math.ceil(step / 30) * 30;
      else if (step >= 10) step = Math.ceil(step / 5) * 5;
      else if (step >= 1) step = Math.max(1, Math.round(step));
      else step = Math.max(1 / this.fps, Math.round(step * this.fps) / this.fps);

      const startT = Math.max(0, Math.floor(visStart / step) * step);
      const endT = Math.min(this.duration, visEnd + step);

      this._thumbQueue = []; // sirf jo abhi dikh raha hai wahi load karo
      for (let t = startT; t <= endT; t += step) {
        const key = t.toFixed(2);
        if (!this.thumbs.has(key) && !this._thumbQueue.some(q => q.key === key)) {
          this._thumbQueue.push({ time: t, key });
        }
      }
      this._processThumbQueue();
    }

    async _processThumbQueue() {
      if (this._extracting || this._destroyed || this.isPlaying) return;
      if (!this.thumbVideo || this.thumbVideo.readyState < 2) return;
      const job = this._thumbQueue.shift();
      if (!job) return;

      this._extracting = true;
      try {
        let seeked = false;
        await new Promise((resolve) => {
          let done = false;
          const finish = (ev) => {
            if (ev) seeked = true;
            if (done) return;
            done = true;
            this.thumbVideo.removeEventListener('seeked', finish);
            resolve();
          };
          this.thumbVideo.addEventListener('seeked', finish);
          try {
            this.thumbVideo.currentTime = Math.max(0, Math.min(this.duration - 0.02, job.time));
          } catch (e) { finish(); }
          setTimeout(() => finish(), 2000);
        });

        if (seeked && this.thumbVideo.readyState >= 2 && this.thumbVideo.videoWidth > 0) {
          const tc = document.createElement('canvas');
          tc.width = 112;
          tc.height = 64;
          const tctx = tc.getContext('2d');
          tctx.drawImage(this.thumbVideo, 0, 0, tc.width, tc.height);
          this.thumbs.set(job.key, tc);
          if (this.thumbs.size > 400) {
            const firstKey = this.thumbs.keys().next().value;
            this.thumbs.delete(firstKey);
          }
        }
      } catch (e) {}

      this._extracting = false;
      this._drawStrip();
      if (this._thumbQueue.length) {
        setTimeout(() => this._processThumbQueue(), 30);
      }
    }

    _drawStrip() {
      if (!this.els?.strip) return;
      const ctx = this.els.strip.getContext('2d');
      const w = this.viewportWidth || 320;
      const h = 96;
      ctx.clearRect(0, 0, w, h);
      ctx.fillStyle = '#0b101a';
      ctx.fillRect(0, 0, w, h);

      const scrollLeft = this.els.scroller.scrollLeft;
      const visStart = scrollLeft / this.pxPerSec;
      const visEnd = (scrollLeft + w) / this.pxPerSec;
      const span = Math.max(0.1, visEnd - visStart);

      let step = span / 5;
      if (step >= 60) step = Math.ceil(step / 30) * 30;
      else if (step >= 10) step = Math.ceil(step / 5) * 5;
      else if (step >= 1) step = Math.max(1, Math.round(step));
      else step = Math.max(1 / this.fps, Math.round(step * this.fps) / this.fps);

      const startT = Math.max(0, Math.floor(visStart / step) * step);
      const endT = Math.min(this.duration, visEnd + step);

      // Also draw subtle vertical grid for frames if zoomed in enough
      const pxPerFrame = this.pxPerSec / this.fps;
      if (pxPerFrame >= 8) {
        ctx.strokeStyle = 'rgba(255,255,255,0.06)';
        ctx.beginPath();
        const firstFrame = Math.floor(visStart * this.fps);
        const lastFrame = Math.ceil(visEnd * this.fps);
        for (let f = firstFrame; f <= lastFrame; f++) {
          const x = (f / this.fps) * this.pxPerSec - scrollLeft;
          ctx.moveTo(x, 0);
          ctx.lineTo(x, h);
        }
        ctx.stroke();
      }

      for (let t = startT; t <= endT; t += step) {
        if (t < 0 || t > this.duration) continue;
        const x = t * this.pxPerSec - scrollLeft;
        const dw = Math.max(18, step * this.pxPerSec);
        const key = t.toFixed(2);
        const thumb = this.thumbs.get(key);
        if (thumb) {
          ctx.drawImage(thumb, x, 0, dw, h);
        } else {
          ctx.fillStyle = '#101827';
          ctx.fillRect(x, 0, dw, h);
        }
        ctx.strokeStyle = '#1c2740';
        ctx.strokeRect(x + 0.5, 0.5, dw - 1, h - 1);
        ctx.fillStyle = 'rgba(255,255,255,0.55)';
        ctx.font = '10px sans-serif';
        const lbl = Time ? Time.fmtTime(t) : Math.round(t) + 's';
        ctx.fillText(lbl, x + 4, h - 6);
      }

      this._queueVisibleThumbs();
    }

    _drawTicks() {
      if (!this.els?.ticks) return;
      const w = this.viewportWidth || 320;
      const scrollLeft = this.els.scroller.scrollLeft;
      const visStart = scrollLeft / this.pxPerSec;
      const visEnd = (scrollLeft + w) / this.pxPerSec;
      const span = Math.max(0.05, visEnd - visStart);
      const targetTicks = 6;
      let step = span / targetTicks;
      const niceSteps = [0.04, 0.1, 0.2, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600];
      let chosen = niceSteps[niceSteps.length - 1];
      for (const s of niceSteps) {
        if (s >= step) { chosen = s; break; }
      }

      const parts = [];
      const startT = Math.max(0, Math.floor(visStart / chosen) * chosen);
      for (let t = startT; t <= visEnd + chosen; t += chosen) {
        if (t < 0 || t > this.duration) continue;
        const x = t * this.pxPerSec - scrollLeft;
        if (x < -20 || x > w + 20) continue;
        const label = Time ? Time.fmtTime(t) : Math.round(t) + 's';
        parts.push(`<span style="position:absolute;left:${x}px;top:2px;transform:translateX(-50%);white-space:nowrap">${label}</span>`);
        parts.push(`<span style="position:absolute;left:${x}px;top:0;width:1px;height:5px;background:#3b4d6e"></span>`);
      }
      this.els.ticks.innerHTML = parts.join('');
    }

    _updateZoomUI() {
      if (!this.els.zoom) return;
      const minP = this._minPxPerSec();
      const maxP = this._maxPxPerSec();
      const norm = (Math.log(Math.max(minP, this.pxPerSec)) - Math.log(minP)) / (Math.log(maxP) - Math.log(minP));
      this.els.zoom.value = String(Math.max(0, Math.min(100, Math.round(norm * 100))));
      if (this.els.zoomLabel) {
        if (this.pxPerSec <= minP * 1.05) {
          this.els.zoomLabel.textContent = 'Full Video';
        } else {
          const secView = this.viewportWidth / this.pxPerSec;
          this.els.zoomLabel.textContent = secView < 10 ? `${secView.toFixed(1)}s view` : `${Math.round(secView)}s view`;
        }
      }
    }

    setPxPerSec(px, keepCenterTime = null) {
      const minP = this._minPxPerSec();
      const maxP = this._maxPxPerSec();
      const newPx = Math.max(minP, Math.min(maxP, px));

      // Zoom hamesha selected area par rahe, video ke beech me na kude
      const centerTime = keepCenterTime != null ? keepCenterTime : (this.startSec + this.endSec) / 2;

      this.pxPerSec = newPx;
      this._applyLayout();
      this._updateZoomUI();

      if (this.els?.scroller && centerTime != null) {
        const newLeft = centerTime * this.pxPerSec - this.viewportWidth / 2;
        this.els.scroller.scrollLeft = Math.max(0, newLeft);
      }
      this._drawStrip();
      this._drawTicks();
    }

    fitAll() {
      this.pxPerSec = this._minPxPerSec();
      this._applyLayout();
      this._updateZoomUI();
      if (this.els?.scroller) this.els.scroller.scrollLeft = 0;
      this._drawStrip();
      this._drawTicks();
    }

    autoZoomToSelection() {
      const selDur = Math.max(0.05, this.endSec - this.startSec);
      const targetPx = (this.viewportWidth * 0.92) / selDur;
      this.setPxPerSec(targetPx, (this.startSec + this.endSec) / 2);
      this.scrollToTime((this.startSec + this.endSec) / 2, true);
    }

    scrollToTime(timeSec, center = true) {
      if (!this.els?.scroller) return;
      const t = Math.max(0, Math.min(this.duration, timeSec));
      const targetLeft = center
        ? (t * this.pxPerSec - this.viewportWidth / 2)
        : (t * this.pxPerSec);
      this.els.scroller.scrollLeft = Math.max(0, Math.min(this.els.scroller.scrollWidth, targetLeft));
      this._drawStrip();
      this._drawTicks();
      this._syncPanSlider();
    }

    _moveSelectionTo(timeSec) {
      const span = this.endSec - this.startSec;
      let ns = Math.max(0, Math.min(this.duration - span, timeSec - span / 2));
      this.startSec = ns;
      this.endSec = Math.min(this.duration, ns + span);
      this._applyLayout();
      this._drawStrip();
      this._emitChange();
      if (this.options.onScrub) this.options.onScrub(this.startSec);
    }

    _setPlayheadInternal(sec) {
      this.playhead = Math.max(0, Math.min(this.duration, sec));
      if (this.els?.playhead) {
        this.els.playhead.style.left = (this.playhead * this.pxPerSec) + 'px';
      }
    }

    setPlayhead(sec) {
      this._setPlayheadInternal(sec);
    }

    setPlaying(playing) {
      this.isPlaying = !!playing;
      if (!this.isPlaying && this.loopPreviewActive) {
        this.loopPreviewActive = false;
        if (this.els.loopBtn) this.els.loopBtn.textContent = '🔁 Loop Preview';
      }
      if (!this.isPlaying && this._thumbQueue.length) {
        setTimeout(() => this._processThumbQueue(), 50);
      }
    }

    stepFrame(dir) {
      const fd = 1 / Math.max(1, this.fps);
      const t = Math.max(0, Math.min(this.duration, this.playhead + dir * fd));
      this._setPlayheadInternal(t);
      if (this.options.onScrub) this.options.onScrub(t);
    }

    stepTime(deltaSec) {
      const t = Math.max(0, Math.min(this.duration, this.playhead + deltaSec));
      this._setPlayheadInternal(t);
      if (this.options.onScrub) this.options.onScrub(t);
    }

    toggleLoopPreview() {
      this.loopPreviewActive = !this.loopPreviewActive;
      if (this.els.loopBtn) {
        this.els.loopBtn.textContent = this.loopPreviewActive ? '⏹ Stop Loop' : '🔁 Loop Preview';
      }
      if (this.options.onLoopPreview) {
        this.options.onLoopPreview(this.loopPreviewActive, this.startSec, this.endSec);
      }
    }

    setDuration(durationSec, fps) {
      this.duration = Math.max(0.05, Number(durationSec) || 1);
      if (fps) this.fps = Math.max(1, Number(fps));
      if (this.pxPerSec < this._minPxPerSec()) this.pxPerSec = this._minPxPerSec();
      this._applyLayout();
      this._updateZoomUI();
      this._drawStrip();
      this._drawTicks();
      this._queueVisibleThumbs();
    }

    setRange(startSec, endSec, center = false) {
      this.startSec = Math.max(0, Math.min(this.duration, Number(startSec) || 0));
      const minDur = Math.min(0.04, 1 / Math.max(1, this.fps));
      this.endSec = Math.max(this.startSec + minDur, Math.min(this.duration, Number(endSec) || this.duration));
      this._applyLayout();
      this._drawStrip();
      this._drawTicks();
      if (center) this.scrollToTime((this.startSec + this.endSec) / 2, true);
      this._emitChange();
    }

    getRange() {
      const dur = Math.max(0.01, this.endSec - this.startSec);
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
      if (this.options.onChange) {
        try { this.options.onChange(this.getRange()); } catch (e) {}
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

    destroy() {
      this._destroyed = true;
      if (this._raf) cancelAnimationFrame(this._raf);
      if (this._ro) this._ro.disconnect();
      if (this._onWinResize) window.removeEventListener('resize', this._onWinResize);
      if (this.thumbVideo) {
        try {
          this.thumbVideo.removeAttribute('src');
          this.thumbVideo.load();
        } catch (e) {}
        this.thumbVideo = null;
      }
      for (const key of this.thumbs.keys()) {
        const c = this.thumbs.get(key);
        if (c && c.width) { c.width = 0; c.height = 0; }
      }
      this.thumbs.clear();
      this._thumbQueue = [];
    }
  }

  root.GifsLabTrimTimeline = TrimTimeline;
})(window);
