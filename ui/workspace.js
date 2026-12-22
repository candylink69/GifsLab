(function (root) {
  const $ = id => document.getElementById(id);
  const Time = root.GifsLabTime;
  const Bitrate = root.GifsLabBitrate;
  const Engine = root.GifsLabEngine;
  const Editor = root.GifsLabEditorUI;
  const Tools = root.GifsLabEditorToolsUI;
  const TrimTL = root.GifsLabTrimTimeline;

  const Workspace = {
    _inited: false,
    mode: 'video',
    media: null,
    videoEl: null,
    decodedFrames: null,
    currentFrameIndex: 0,
    playing: false,
    canvas: null,
    canvasWrap: null,
    interactiveLayer: null,
    toolPanelEl: null,
    trimTimeline: null,
    trimState: { startSec: 0, endSec: 1, durationSec: 1, frameCount: 24, fps: 24 },
    output: {
      preserveOriginal: true,
      resolutionCap: 0,
      targetSizeMB: 0,
      fps: 24,
      ditherMode: 'anchored_hybrid',
      ditherStrength: 0.85,
      lossy: true,
      loop: 0,
      outputName: ''
    },
    result: null,
    processing: false,
    loadToken: 0,
    activeTab: 'transform',
    els: {},
    _raf: 0,
    _reversePreviewCache: null,
    _scratchSrc: null,

    async init() {
      if (this._inited) return this;
      this._inited = true;
      this.ensureScreen();
      Editor.init(this);
      Tools.init(this);
      this.bindShell();
      return this;
    },

    _buildScreenHTML() {
      return `
        <div class="topbar">
          <button class="back-btn" data-ws-back>← Back</button>
          <div class="topbar-brand">
            <img src="favicon.png" alt="GifsLab" onerror="this.style.display='none';this.nextElementSibling.style.display='inline'">
            <span>GifsLab</span>
          </div>
          <div style="margin-left:auto;display:flex;gap:6px">
            <button class="mini-btn" data-ws-undo disabled>↶</button>
            <button class="mini-btn" data-ws-redo disabled>↷</button>
          </div>
        </div>

        <h2 class="screen-title" data-ws-title>GifsLab Workspace</h2>

        <section class="card ws-preview-card">
          <div class="ws-stage" style="position:relative;background:#0a0f18;border:1px solid #26344e;border-radius:11px;overflow:hidden;display:flex;align-items:center;justify-content:center;min-height:180px">
            <video data-ws-video playsinline muted preload="auto" style="position:absolute;inset:0;width:100%;height:100%;object-fit:contain;opacity:0;pointer-events:none"></video>
            <div data-ws-canvas-wrap style="position:relative;display:inline-block;line-height:0;max-width:100%;z-index:2">
              <canvas data-ws-canvas style="display:block;max-width:100%;max-height:min(340px,34vh);width:auto;height:auto;background:#0a0f18"></canvas>
              <div data-ws-interactive-layer style="position:absolute;inset:0;touch-action:none;overflow:hidden"></div>
            </div>
            <div style="position:absolute;left:8px;top:8px;background:rgba(7,10,16,.72);padding:4px 8px;border-radius:6px;font-size:11px;color:#7dd3fc;z-index:5" data-ws-badge>—</div>
            <button class="mini-btn" data-ws-play-toggle style="position:absolute;right:8px;bottom:8px;background:rgba(7,10,16,.82);z-index:5;width:38px;height:38px;border-radius:10px;font-size:15px">▶</button>
          </div>
          <div style="font-size:11px;color:#8b9bb4;margin-top:6px;text-align:center" data-ws-play-hint>▶ dabane par sirf selected range loop me chalega (live edits ke saath)</div>
        </section>

        <section class="card" data-ws-trim-card>
          <div class="card-title"><span class="step-badge">1</span> Timeline & Trim (Full Video · Swipe to Scroll · Frame Accurate)</div>
          <div id="wsTrimTimeline"></div>
        </section>

        <section class="card">
          <div class="card-title"><span class="step-badge">2</span> Live Editing Tools</div>
          <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:10px" data-ws-tabs>
            ${[
              ['transform', 'Crop/Zoom'],
              ['speed', 'Speed'],
              ['color', 'Color'],
              ['frames', 'Frames'],
              ['overlay', 'Text/Sticker'],
              ['redact', 'Redact']
            ].map(([id, label]) => `<button type="button" class="mini-btn" data-ws-tab="${id}" style="padding:7px 10px;border-radius:8px;font-size:11.5px">${label}</button>`).join('')}
          </div>
          <div data-ws-tool-panel></div>
        </section>

        <section class="card">
          <div class="card-title"><span class="step-badge">3</span> GIF Output Settings (GIF89a · Infinite Loop)</div>
          <div class="grid-2">
            <div class="field">
              <label>Resolution Mode</label>
              <select data-ws-res-mode>
                <option value="original">Original Resolution (Default)</option>
                <option value="cap1080">Cap 1080p</option>
                <option value="cap720">Cap 720p</option>
                <option value="cap480">Cap 480p</option>
                <option value="custom">Custom Max Side</option>
              </select>
            </div>
            <div class="field">
              <label>Target Size (MB, optional)</label>
              <input type="number" data-ws-target-mb min="0" step="0.1" placeholder="Auto / Original">
            </div>
          </div>
          <div class="grid-2" style="margin-top:8px">
            <div class="field">
              <label>Dithering Mode</label>
              <select data-ws-dither>
                <option value="anchored_hybrid">Anchored Hybrid (Recommended)</option>
                <option value="sierra_lite">Sierra Lite (High Quality)</option>
                <option value="blue_noise">Blue Noise Ordered (Stable)</option>
                <option value="none">None (Smallest)</option>
              </select>
            </div>
            <div class="field">
              <label>Output Filename</label>
              <input type="text" data-ws-filename placeholder="auto_gifslab.gif">
            </div>
          </div>
          <div class="summary-box" data-ws-estimate style="margin-top:10px">Loading...</div>
          <button class="btn btn-primary" data-ws-generate disabled>⚡ Generate Loop GIF</button>
          <div class="progress-wrap" data-ws-progress style="display:none">
            <div class="progress-bar-bg"><div class="progress-fill" data-ws-progress-fill></div></div>
            <div class="status-text" data-ws-status>Ready</div>
            <button type="button" class="btn btn-secondary" data-ws-cancel style="margin-top:6px">✕ Cancel</button>
          </div>
        </section>

        <section class="card" data-ws-output-card style="display:none">
          <div class="card-title"><span class="step-badge">4</span> Generated GIF (Looping)</div>
          <div style="background:#0a0f18;border:1px solid #26344e;border-radius:11px;padding:8px;text-align:center">
            <img data-ws-result-img alt="GIF preview" style="max-width:100%;max-height:300px;border-radius:8px;display:inline-block">
          </div>
          <div class="stats-grid" style="margin-top:8px">
            <div class="stat-box"><div class="val" data-ws-out-size>—</div><div class="lbl">File Size</div></div>
            <div class="stat-box"><div class="val" data-ws-out-res>—</div><div class="lbl">Resolution</div></div>
            <div class="stat-box"><div class="val" data-ws-out-dur>—</div><div class="lbl">Duration</div></div>
          </div>
          <div class="stats-grid" style="margin-top:6px">
            <div class="stat-box"><div class="val" data-ws-out-fps>—</div><div class="lbl">FPS</div></div>
            <div class="stat-box"><div class="val" data-ws-out-frames>—</div><div class="lbl">Frames</div></div>
            <div class="stat-box"><div class="val" data-ws-out-loop>∞</div><div class="lbl">Loop</div></div>
          </div>
          <button class="btn btn-primary" data-ws-save-lib style="margin-top:10px">💾 Save to Library (Custom Folder)</button>
          <div class="btn-row" style="margin-top:8px">
            <button class="btn btn-secondary" data-ws-save-gallery>📱 Save to Gallery</button>
            <button class="btn btn-secondary" data-ws-download>⬇ Download</button>
            <button class="btn btn-secondary" data-ws-share>📤 Share</button>
          </div>
        </section>
      `;
    },

    ensureScreen() {
      let screen = $('screen-workspace');
      if (!screen) {
        screen = document.createElement('div');
        screen.id = 'screen-workspace';
        screen.className = 'screen';
        document.body.appendChild(screen);
      }
      if (!screen.dataset.ready) {
        screen.innerHTML = this._buildScreenHTML();
        screen.dataset.ready = '1';
      }
      this._cacheEls(screen);
      return screen;
    },

    _cacheEls(screen) {
      this.els = {
        screen,
        video: screen.querySelector('[data-ws-video]'),
        canvas: screen.querySelector('[data-ws-canvas]'),
        canvasWrap: screen.querySelector('[data-ws-canvas-wrap]'),
        interactiveLayer: screen.querySelector('[data-ws-interactive-layer]'),
        badge: screen.querySelector('[data-ws-badge]'),
        playToggle: screen.querySelector('[data-ws-play-toggle]'),
        trimCard: screen.querySelector('[data-ws-trim-card]'),
        trimHost: screen.querySelector('#wsTrimTimeline'),
        tabs: screen.querySelector('[data-ws-tabs]'),
        toolPanel: screen.querySelector('[data-ws-tool-panel]'),
        resMode: screen.querySelector('[data-ws-res-mode]'),
        targetMb: screen.querySelector('[data-ws-target-mb]'),
        dither: screen.querySelector('[data-ws-dither]'),
        filename: screen.querySelector('[data-ws-filename]'),
        estimate: screen.querySelector('[data-ws-estimate]'),
        generateBtn: screen.querySelector('[data-ws-generate]'),
        progressWrap: screen.querySelector('[data-ws-progress]'),
        progressFill: screen.querySelector('[data-ws-progress-fill]'),
        status: screen.querySelector('[data-ws-status]'),
        cancelBtn: screen.querySelector('[data-ws-cancel]'),
        outputCard: screen.querySelector('[data-ws-output-card]'),
        resultImg: screen.querySelector('[data-ws-result-img]'),
        outSize: screen.querySelector('[data-ws-out-size]'),
        outRes: screen.querySelector('[data-ws-out-res]'),
        outDur: screen.querySelector('[data-ws-out-dur]'),
        outFps: screen.querySelector('[data-ws-out-fps]'),
        outFrames: screen.querySelector('[data-ws-out-frames]'),
        outLoop: screen.querySelector('[data-ws-out-loop]'),
        saveLibBtn: screen.querySelector('[data-ws-save-lib]'),
        saveGalleryBtn: screen.querySelector('[data-ws-save-gallery]'),
        downloadBtn: screen.querySelector('[data-ws-download]'),
        shareBtn: screen.querySelector('[data-ws-share]'),
        undoBtn: screen.querySelector('[data-ws-undo]'),
        redoBtn: screen.querySelector('[data-ws-redo]')
      };
      this.canvas = this.els.canvas;
      this.canvasWrap = this.els.canvasWrap;
      this.interactiveLayer = this.els.interactiveLayer;
      this.toolPanelEl = this.els.toolPanel;
      this.videoEl = this.els.video;
    },

    bindShell() {
      const s = this.els.screen;
      if (s._wsBound) return;
      s._wsBound = true;

      s.querySelector('[data-ws-back]')?.addEventListener('click', () => {
        this.stopPlayback();
        this.cancelProcessing();
        this.cleanupMedia();
        if (window.App?.internalBack) window.App.internalBack();
        else if (window.App?.navigateTo) window.App.navigateTo('home');
      });

      this.els.undoBtn?.addEventListener('click', () => Editor.undo());
      this.els.redoBtn?.addEventListener('click', () => Editor.redo());

      this.els.tabs?.querySelectorAll('[data-ws-tab]').forEach(btn => {
        btn.addEventListener('click', () => {
          this.activeTab = btn.dataset.wsTab;
          if (this.activeTab === 'transform') Editor.uiMode = 'crop';
          this.highlightTab();
          Tools.render(this.activeTab);
          Editor.renderPreview();
          this.refreshInteractiveLayer();
        });
      });

      this.els.playToggle?.addEventListener('click', () => this.togglePlay());

      this.els.resMode?.addEventListener('change', () => { this.syncOutputOptions(); this.computeEstimate(); });
      this.els.targetMb?.addEventListener('input', () => { this.syncOutputOptions(); this.computeEstimate(); });
      this.els.dither?.addEventListener('change', () => { this.syncOutputOptions(); this.computeEstimate(); });
      this.els.filename?.addEventListener('input', () => { this.output.outputName = this.els.filename.value.trim(); });

      this.els.generateBtn?.addEventListener('click', () => this.generate());
      this.els.cancelBtn?.addEventListener('click', () => this.cancelProcessing());
      this.els.saveLibBtn?.addEventListener('click', () => this.saveToLibrary());
      this.els.saveGalleryBtn?.addEventListener('click', () => this.saveToGallery());
      this.els.downloadBtn?.addEventListener('click', () => this.downloadResult());
      this.els.shareBtn?.addEventListener('click', () => this.shareResult());

      // Canvas / video seeked live render
      this.els.video?.addEventListener('seeked', () => {
        if (!this.playing) {
          Editor.renderPreview();
        }
      });
      this.els.video?.addEventListener('loadeddata', () => {
        if (this.mode === 'video') Editor.renderPreview();
      });
    },

    highlightTab() {
      this.els.tabs?.querySelectorAll('[data-ws-tab]').forEach(b => {
        const on = b.dataset.wsTab === this.activeTab;
        b.style.background = on ? '#132a3e' : '#182233';
        b.style.borderColor = on ? '#00d2ff' : '#2e3e5c';
        b.style.color = on ? '#7dd3fc' : '#cbd5e1';
      });
    },

    async openVideo(file) {
      const token = ++this.loadToken;
      this.stopPlayback();
      this.cleanupMedia();

      this.mode = 'video';
      this.media = {
        file,
        name: file.name || 'video',
        size: file.size || 0,
        width: 0,
        height: 0,
        duration: 0,
        fps: 24
      };
      this.decodedFrames = null;
      this.result = null;
      this.activeTab = 'transform';
      Editor.resetForNewMedia();

      this.els.outputCard.style.display = 'none';
      this.els.trimCard.style.display = 'block';
      this.els.badge.textContent = 'Loading video...';
      this.els.generateBtn.disabled = true;

      const url = URL.createObjectURL(file);
      this._objectUrl = url;

      const v = this.els.video;
      v.src = url;
      v.loop = false;
      v.muted = true;
      v.playsInline = true;

      try {
        await new Promise((resolve, reject) => {
          if (v.readyState >= 1 && v.videoWidth) return resolve();
          const onMeta = () => { cleanup(); resolve(); };
          const onErr = () => { cleanup(); reject(new Error('Video load failed')); };
          const cleanup = () => {
            v.removeEventListener('loadedmetadata', onMeta);
            v.removeEventListener('error', onErr);
          };
          v.addEventListener('loadedmetadata', onMeta);
          v.addEventListener('error', onErr);
          setTimeout(() => { cleanup(); reject(new Error('Video metadata timeout')); }, 15000);
        });

        if (token !== this.loadToken) return;

        const width = v.videoWidth;
        const height = v.videoHeight;
        const duration = isFinite(v.duration) ? v.duration : 0;
        if (!width || !height || !duration) throw new Error('Invalid video metadata');

        let fps = 24;
        try { fps = await Engine.probeVideoFps(v); } catch (e) {}
        if (token !== this.loadToken) return;

        this.media.width = width;
        this.media.height = height;
        this.media.duration = duration;
        this.media.fps = fps;

        try { v.currentTime = 0; } catch (e) {}

        this.els.badge.textContent = `${width}×${height} · ${Time.fmtTimePrecise(duration)} · ${Math.round(fps)} fps`;

        if (this.trimTimeline) {
          this.trimTimeline.destroy();
          this.trimTimeline = null;
        }

        this.trimTimeline = new TrimTL(this.els.trimHost, {
          videoEl: v,
          fps,
          duration,
          startSec: 0,
          endSec: Math.min(duration, 2),
          onScrub: (t) => this.seekVideoTo(t),
          onLoopPreview: (active) => {
            if (active) {
              this.playing = false;
              this.startVideoRangeLoop();
            } else {
              this.stopPlayback();
            }
          },
          onChange: (r) => {
            this.trimState = r;
            this.computeEstimate();
          }
        }).mount();

        this.trimTimeline.setDuration(duration, fps);
        const defEnd = Math.min(duration, Math.max(0.5, Math.min(2, duration)));
        this.trimTimeline.setRange(0, defEnd, false);
        this.trimState = this.trimTimeline.getRange();

        Editor.init(this);
        this.highlightTab();
        Tools.render(this.activeTab);
        Editor.renderPreview();
        this.refreshInteractiveLayer();
        this.computeEstimate();
        this.els.generateBtn.disabled = false;
      } catch (err) {
        console.error(err);
        this.els.badge.textContent = '❌ ' + err.message;
        if (window.App?.toast) App.toast('Video load failed: ' + err.message, 'error');
      }
    },

    async openGif(file, intent = 'editor') {
      const token = ++this.loadToken;
      this.stopPlayback();
      this.cleanupMedia();

      this.mode = 'gif';
      this.media = {
        file,
        name: file.name || 'animation.gif',
        size: file.size || 0,
        width: 0,
        height: 0,
        duration: 0,
        fps: 10
      };
      this.result = null;
      this.activeTab = 'transform';
      Editor.resetForNewMedia();

      this.els.outputCard.style.display = 'none';
      this.els.badge.textContent = 'Decoding GIF frames...';
      this.els.generateBtn.disabled = true;

      try {
        const decoded = await Engine.decodeGif(file);
        if (token !== this.loadToken) return;
        if (!decoded || !decoded.frames || !decoded.frames.length || !decoded.width || !decoded.height) {
          throw new Error('Invalid or empty GIF');
        }

        for (const f of decoded.frames) {
          if (!f.width) f.width = decoded.width;
          if (!f.height) f.height = decoded.height;
          if (!f.delayCS) f.delayCS = 4;
        }

        this.decodedFrames = decoded.frames;
        this.currentFrameIndex = 0;

        const totalCS = decoded.frames.reduce((a, f) => a + (f.delayCS || 4), 0);
        const duration = Math.max(0.01, totalCS / 100);
        const fps = decoded.frames.length / duration;

        this.media.width = decoded.width;
        this.media.height = decoded.height;
        this.media.duration = duration;
        this.media.fps = Math.max(1, Math.round(fps));

        this.els.badge.textContent = `${decoded.width}×${decoded.height} · ${decoded.frames.length} frames · ${Time.fmtTimePrecise(duration)}`;

        if (this.trimTimeline) {
          this.trimTimeline.destroy();
          this.trimTimeline = null;
        }
        this.els.trimCard.style.display = 'none';

        Editor.init(this);
        this.highlightTab();
        Tools.render(this.activeTab);
        Editor.renderPreview();
        this.refreshInteractiveLayer();
        this.computeEstimate();
        this.els.generateBtn.disabled = false;
      } catch (err) {
        console.error(err);
        this.els.badge.textContent = '❌ ' + err.message;
        if (window.App?.toast) App.toast('GIF decode failed: ' + err.message, 'error');
      }
    },

    seekVideoTo(t) {
      if (this.mode !== 'video' || !this.els.video) return;
      const v = this.els.video;
      const maxT = Math.max(0, (this.media?.duration || 0) - 0.02);
      const target = Math.max(0, Math.min(maxT, t));
      try {
        v.currentTime = target;
      } catch (e) {}
      if (this.playing) {
        this.els.video.pause();
        this.playing = false;
        this.updatePlayButton();
        this.trimTimeline?.setPlaying(false);
      }
      // Render on next frame after seek
      requestAnimationFrame(() => {
        Editor.renderPreview();
        this.trimTimeline?.setPlayhead(target);
      });
    },

    updatePlayButton() {
      if (this.els.playToggle) {
        this.els.playToggle.textContent = this.playing ? '⏸' : '▶';
      }
    },

    togglePlay() {
      if (this.playing) {
        this.stopPlayback();
        Editor.renderPreview();
        this.refreshInteractiveLayer();
        return;
      }
      if (this.mode === 'video') {
        this.startVideoRangeLoop();
      } else if (this.mode === 'gif') {
        this.startGifLoop();
      }
    },

    async startVideoRangeLoop() {
      if (this.mode !== 'video' || !this.els.video) return;
      const st = Editor.state || Editor.defaultEditState();

      // If reverse or boomerang requested, use captured low-res preview frames for smooth live reverse/boomerang
      if (st.reverse || st.boomerang) {
        this.playing = true;
        this.updatePlayButton();
        this.trimTimeline?.setPlaying(true);
        this.refreshInteractiveLayer();
        try {
          if (!this._reversePreviewCache) {
            const range = this.trimTimeline ? this.trimTimeline.getRange() : this.trimState;
            const dur = Math.min(8, Math.max(0.2, range.endSec - range.startSec));
            const start = range.startSec;
            const end = Math.min(range.endSec, start + dur);
            this.els.playToggle.textContent = '⏳';
            const captured = await this.captureLowResPreviewFrames(start, end, 12);
            if (captured && captured.frames.length) {
              this._reversePreviewCache = captured.frames;
            }
          }
          if (this.playing && this._reversePreviewCache) {
            this._playFramesLoop(this._reversePreviewCache, st);
            return;
          }
        } catch (e) {}
      }

      // Normal forward loop using video element
      const v = this.els.video;
      const range = this.trimTimeline ? this.trimTimeline.getRange() : this.trimState;
      const start = range.startSec;
      const end = Math.max(start + 0.05, range.endSec);

      if (v.currentTime < start || v.currentTime >= end - 0.02) {
        v.currentTime = start;
      }
      try { v.playbackRate = Math.max(0.25, Math.min(4, Number(st.speed) || 1)); } catch (e) {}

      this.playing = true;
      this.updatePlayButton();
      this.trimTimeline?.setPlaying(true);
      this.refreshInteractiveLayer();

      try { await v.play(); } catch (e) {}

      const step = () => {
        if (!this.playing || this.mode !== 'video') return;
        const live = this.trimTimeline ? this.trimTimeline.getRange() : this.trimState;
        const start = live.startSec, end = Math.max(start + 0.05, live.endSec);
        const cur = v.currentTime;
        if (cur >= end - 0.025 || cur < start - 0.15) {
          try { v.currentTime = start; } catch (e) {}
        }
        this.trimTimeline?.setPlayhead(cur);
        Editor.renderPreview({ forceUncropped: false });
        this._raf = requestAnimationFrame(step);
      };
      this._raf = requestAnimationFrame(step);
    },

    async captureLowResPreviewFrames(startSec, endSec, fps = 12) {
      if (this.mode !== 'video' || !this.media?.file) return null;
      const v = this.els.video;
      const wasTime = v.currentTime;
      const w = this.media.width, h = this.media.height;
      const maxSide = 420;
      const scale = Math.min(1, maxSide / Math.max(w, h));
      const pw = Math.max(2, Math.round(w * scale));
      const ph = Math.max(2, Math.round(h * scale));

      const canvas = document.createElement('canvas');
      canvas.width = pw;
      canvas.height = ph;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });

      const total = Math.max(2, Math.min(120, Math.round((endSec - startSec) * fps)));
      const frames = [];

      const seekTo = (sec) => new Promise((resolve) => {
        let done = false;
        const finish = () => { if (!done) { done = true; v.removeEventListener('seeked', finish); resolve(); } };
        v.addEventListener('seeked', finish);
        try { v.currentTime = Math.max(0, Math.min(this.media.duration - 0.02, sec)); } catch (e) { finish(); }
        setTimeout(finish, 300);
      });

      const wasPaused = v.paused;
      try { v.pause(); } catch (e) {}

      for (let i = 0; i < total; i++) {
        const t = startSec + ((endSec - startSec) * i) / Math.max(1, total - 1);
        await seekTo(t);
        ctx.drawImage(v, 0, 0, pw, ph);
        const id = ctx.getImageData(0, 0, pw, ph);
        frames.push({
          index: i,
          rgba: new Uint8ClampedArray(id.data),
          width: pw,
          height: ph,
          delayCS: Math.max(2, Math.round(100 / fps)),
          srcW: w,
          srcH: h
        });
      }

      try { v.currentTime = wasTime; if (!wasPaused) v.play().catch(() => {}); } catch (e) {}
      return { frames };
    },

    _playFramesLoop(frames, st) {
      this.stopPlaybackInternal();
      this.playing = true;
      this.updatePlayButton();
      let order = frames.slice();
      if (st.reverse) order.reverse();

      const buildSequence = () => {
        if (st.boomerang) {
          return order.concat(order.slice(0, -1).reverse());
        }
        return order;
      };
      const seq = buildSequence();
      const speed = Math.max(0.25, Number(st.speed) || 1);
      let idx = 0;
      let last = performance.now();

      const tick = (now) => {
        if (!this.playing) return;
        const frame = seq[idx % seq.length];
        const delay = Math.max(20, ((frame.delayCS || 8) * 10) / speed);
        if (now - last >= delay) {
          last = now;
          idx++;
          // Render low-res frame scaled to media dimensions via Editor live render
          const srcCanvas = this._scratchSrc || document.createElement('canvas');
          this._scratchSrc = srcCanvas;
          srcCanvas.width = frame.width;
          srcCanvas.height = frame.height;
          srcCanvas.getContext('2d').putImageData(
            new ImageData(new Uint8ClampedArray(frame.rgba), frame.width, frame.height),
            0,
            0
          );
          Editor.renderToCanvas(this.canvas, srcCanvas, frame.width, frame.height, { forceUncropped: false });
        }
        this._raf = requestAnimationFrame(tick);
      };
      this._raf = requestAnimationFrame(tick);
    },

    startGifLoop() {
      if (this.mode !== 'gif' || !this.decodedFrames?.length) return;
      this.stopPlaybackInternal();
      this.playing = true;
      this.updatePlayButton();
      this.refreshInteractiveLayer();

      const st = Editor.state || Editor.defaultEditState();
      let baseOrder = (st.frameOrder && st.frameOrder.length)
        ? st.frameOrder.map(i => this.decodedFrames[i]).filter(Boolean)
        : this.decodedFrames.slice();

      if (st.reverse) baseOrder = baseOrder.slice().reverse();
      const seq = st.boomerang
        ? baseOrder.concat(baseOrder.slice(0, -1).reverse())
        : baseOrder;

      if (!seq.length) return;
      const speed = Math.max(0.25, Number(st.speed) || 1);
      let idx = 0;
      let last = performance.now();

      const tick = (now) => {
        if (!this.playing) return;
        const f = seq[idx % seq.length];
        const delay = Math.max(20, ((f.delayCS || 4) * 10) / speed);
        if (now - last >= delay) {
          last = now;
          this.currentFrameIndex = (idx % seq.length);
          idx++;
          // Render directly from seq[idx]
          const cur = seq[(idx - 1) % seq.length];
          const srcCanvas = this._scratchSrc || document.createElement('canvas');
          this._scratchSrc = srcCanvas;
          srcCanvas.width = cur.width;
          srcCanvas.height = cur.height;
          srcCanvas.getContext('2d').putImageData(
            new ImageData(new Uint8ClampedArray(cur.rgba), cur.width, cur.height),
            0,
            0
          );
          Editor.renderToCanvas(this.canvas, srcCanvas, cur.width, cur.height, { forceUncropped: false });
          this.updateFrameBadge();
        }
        this._raf = requestAnimationFrame(tick);
      };
      this._raf = requestAnimationFrame(tick);
    },

    stopPlaybackInternal() {
      if (this._raf) cancelAnimationFrame(this._raf);
      this._raf = 0;
      this.playing = false;
      if (this.mode === 'video' && this.els.video) {
        try { this.els.video.pause(); } catch (e) {}
      }
      this.updatePlayButton();
      this.trimTimeline?.setPlaying(false);
    },

    stopPlayback() {
      this.stopPlaybackInternal();
      this._reversePreviewCache = null;
    },

    restartPlaybackIfNeeded() {
      if (!this.playing) return;
      this.stopPlayback();
      this.togglePlay();
    },

    updateFrameBadge() {
      if (!this.els.badge || this.mode !== 'gif') return;
      const f = this.decodedFrames?.[this.currentFrameIndex];
      this.els.badge.textContent = `${this.media.width}×${this.media.height} · Frame ${this.currentFrameIndex + 1}/${this.decodedFrames.length} · ${(f?.delayCS || 4) * 10}ms`;
    },

    updateUndoRedoButtons() {
      if (this.els.undoBtn) this.els.undoBtn.disabled = Editor.undoStack.length <= 1;
      if (this.els.redoBtn) this.els.redoBtn.disabled = Editor.redoStack.length === 0;
    },

    refreshToolPanel() {
      Tools.render(this.activeTab);
    },

    // ---------------- Interactive Overlay Layer (Manual Crop / PanZoom / Sticker Drag / Redact Draw) ----------------
    refreshInteractiveLayer() {
      const layer = this.interactiveLayer;
      if (!layer) return;
      layer.innerHTML = '';

      const Ed = Editor;
      const st = Ed.state;
      if (!st) return;

      // In GIF mode, trim card hidden; still allow live editing on canvas

      if (this.activeTab === 'transform' && Ed.uiMode === 'crop' && !this.playing) {
        // Crop box overlay
        const crop = st.crop || { x: 0, y: 0, w: 1, h: 1 };
        const box = document.createElement('div');
        box.style.cssText = `position:absolute;left:${crop.x * 100}%;top:${crop.y * 100}%;width:${crop.w * 100}%;height:${crop.h * 100}%;border:2px solid #ff2a85;box-sizing:border-box;box-shadow:0 0 0 9999px rgba(0,0,0,0.55);pointer-events:auto;touch-action:none;cursor:move;z-index:3;`;
        box.innerHTML = `
          <div style="position:absolute;left:33.33%;top:0;bottom:0;width:1px;background:rgba(255,255,255,0.35);pointer-events:none"></div>
          <div style="position:absolute;left:66.66%;top:0;bottom:0;width:1px;background:rgba(255,255,255,0.35);pointer-events:none"></div>
          <div style="position:absolute;top:33.33%;left:0;right:0;height:1px;background:rgba(255,255,255,0.35);pointer-events:none"></div>
          <div style="position:absolute;top:66.66%;left:0;right:0;height:1px;background:rgba(255,255,255,0.35);pointer-events:none"></div>
        `;

        const handles = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];
        handles.forEach(h => {
          const hd = document.createElement('div');
          const size = 22;
          let css = 'position:absolute;width:14px;height:14px;background:#7b2ff7;border:2px solid #fff;border-radius:4px;touch-action:none;z-index:5;';
          if (h === 'nw') css += 'left:-7px;top:-7px;cursor:nwse-resize;';
          if (h === 'n') css += 'left:50%;top:-7px;transform:translateX(-50%);cursor:ns-resize;';
          if (h === 'ne') css += 'right:-7px;top:-7px;cursor:nesw-resize;';
          if (h === 'e') css += 'right:-7px;top:50%;transform:translateY(-50%);cursor:ew-resize;';
          if (h === 'se') css += 'right:-7px;bottom:-7px;cursor:nwse-resize;';
          if (h === 's') css += 'left:50%;bottom:-7px;transform:translateX(-50%);cursor:ns-resize;';
          if (h === 'sw') css += 'left:-7px;bottom:-7px;cursor:nesw-resize;';
          if (h === 'w') css += 'left:-7px;top:50%;transform:translateY(-50%);cursor:ew-resize;';
          hd.style.cssText = css;
          hd.dataset.handle = h;
          hd.addEventListener('pointerdown', (e) => {
            e.stopPropagation();
            e.preventDefault();
            const startX = e.clientX, startY = e.clientY;
            const rect = layer.getBoundingClientRect();
            const orig = { ...st.crop };
            const move = (ev) => {
              const dx = (ev.clientX - startX) / rect.width;
              const dy = (ev.clientY - startY) / rect.height;
              let { x, y, w, h: ch } = orig;
              let nx = x, ny = y, nw = w, nh = ch;

              if (h.includes('w')) { nx = Math.min(x + dx, x + w - 0.05); nw = w + (x - nx); }
              if (h.includes('e')) { nw = Math.max(0.05, Math.min(1 - x, w + dx)); }
              if (h.includes('n')) { ny = Math.min(y + dy, y + ch - 0.05); nh = ch + (y - ny); }
              if (h.includes('s')) { nh = Math.max(0.05, Math.min(1 - y, ch + dy)); }

              nx = Math.max(0, Math.min(1 - 0.05, nx));
              ny = Math.max(0, Math.min(1 - 0.05, ny));
              nw = Math.max(0.05, Math.min(1 - nx, nw));
              nh = Math.max(0.05, Math.min(1 - ny, nh));

              // Aspect lock if chosen
              if (st.aspect && st.aspect !== 'free') {
                const media = this.media || { width: 1, height: 1 };
                const parts = st.aspect.split(':').map(Number);
                const ratio = parts[0] / parts[1];
                const srcRatio = media.width / media.height;
                const targetNormWOverH = ratio / srcRatio; // normalized w/h ratio
                if (h.includes('e') || h.includes('w')) {
                  nh = Math.max(0.05, Math.min(1 - ny, nw / targetNormWOverH));
                } else if (h.includes('n') || h.includes('s')) {
                  nw = Math.max(0.05, Math.min(1 - nx, nh * targetNormWOverH));
                }
              }

              st.crop = { x: nx, y: ny, w: nw, h: nh };
              Ed.renderPreview();
              this.computeEstimate();
              // update box directly for smooth drag
              box.style.left = (nx * 100) + '%';
              box.style.top = (ny * 100) + '%';
              box.style.width = (nw * 100) + '%';
              box.style.height = (nh * 100) + '%';
            };
            const up = () => {
              window.removeEventListener('pointermove', move);
              window.removeEventListener('pointerup', up);
              window.removeEventListener('pointercancel', up);
              Ed.pushHistory();
              this.refreshToolPanel();
              this.refreshInteractiveLayer();
            };
            window.addEventListener('pointermove', move);
            window.addEventListener('pointerup', up);
            window.addEventListener('pointercancel', up);
          });
          box.appendChild(hd);
        });

        // Drag inside box to move crop
        box.addEventListener('pointerdown', (e) => {
          if (e.target !== box) return;
          e.preventDefault();
          e.stopPropagation();
          const startX = e.clientX, startY = e.clientY;
          const rect = layer.getBoundingClientRect();
          const orig = { ...st.crop };
          const move = (ev) => {
            const dx = (ev.clientX - startX) / rect.width;
            const dy = (ev.clientY - startY) / rect.height;
            const nx = Math.max(0, Math.min(1 - orig.w, orig.x + dx));
            const ny = Math.max(0, Math.min(1 - orig.h, orig.y + dy));
            st.crop = { x: nx, y: ny, w: orig.w, h: orig.h };
            box.style.left = (nx * 100) + '%';
            box.style.top = (ny * 100) + '%';
            Ed.renderPreview();
            this.computeEstimate();
          };
          const up = () => {
            window.removeEventListener('pointermove', move);
            window.removeEventListener('pointerup', up);
            window.removeEventListener('pointercancel', up);
            Ed.pushHistory();
            this.refreshToolPanel();
            this.refreshInteractiveLayer();
          };
          window.addEventListener('pointermove', move);
          window.addEventListener('pointerup', up);
          window.addEventListener('pointercancel', up);
        });

        layer.appendChild(box);
        return;
      }

      if (this.activeTab === 'transform' && Ed.uiMode === 'panzoom' && !this.playing) {
        // Drag to pan + wheel/pinch zoom live
        layer.style.cursor = 'grab';
        const onDown = (e) => {
          e.preventDefault();
          const startX = e.clientX, startY = e.clientY;
          const rect = layer.getBoundingClientRect();
          const origPanX = st.panX || 0;
          const origPanY = st.panY || 0;
          const zoom = st.zoom || 1;
          const move = (ev) => {
            const dx = (ev.clientX - startX) / rect.width;
            const dy = (ev.clientY - startY) / rect.height;
            st.panX = Math.max(-1, Math.min(1, origPanX + dx * zoom));
            st.panY = Math.max(-1, Math.min(1, origPanY + dy * zoom));
            Ed.renderPreview();
          };
          const up = () => {
            window.removeEventListener('pointermove', move);
            window.removeEventListener('pointerup', up);
            window.removeEventListener('pointercancel', up);
            Ed.pushHistory();
            this.refreshToolPanel();
          };
          window.addEventListener('pointermove', move);
          window.addEventListener('pointerup', up);
          window.addEventListener('pointercancel', up);
        };
        layer.addEventListener('pointerdown', onDown);
        layer.addEventListener('wheel', (e) => {
          e.preventDefault();
          const factor = e.deltaY < 0 ? 1.08 : 0.92;
          st.zoom = Math.max(1, Math.min(4, (st.zoom || 1) * factor));
          Ed.renderPreview();
          this.refreshToolPanel();
        }, { passive: false });
        return;
      }

      if (this.activeTab === 'overlay' && !this.playing) {
        const overlays = st.overlays || [];
        overlays.forEach((ov) => {
          const el = document.createElement('div');
          const isSel = Ed.selectedOverlayId === ov.id;
          el.style.cssText = `position:absolute;left:${(ov.x || 0.5) * 100}%;top:${(ov.y || 0.5) * 100}%;transform:translate(-50%,-50%);padding:4px 6px;border:1px ${isSel ? 'solid #00d2ff' : 'dashed rgba(255,255,255,0.4)'};border-radius:6px;background:${isSel ? 'rgba(0,210,255,0.12)' : 'transparent'};font-size:11px;color:#fff;pointer-events:auto;touch-action:none;cursor:move;white-space:nowrap;z-index:4;`;
          el.textContent = ov.type === 'text' ? ov.text : '🖼️';
          el.addEventListener('pointerdown', (e) => {
            e.preventDefault();
            e.stopPropagation();
            Ed.selectedOverlayId = ov.id;
            Ed.renderPreview();
            this.refreshToolPanel();
            const rect = layer.getBoundingClientRect();
            const startX = e.clientX, startY = e.clientY;
            const origX = ov.x || 0.5, origY = ov.y || 0.5;
            const move = (ev) => {
              ov.x = Math.max(0, Math.min(1, origX + (ev.clientX - startX) / rect.width));
              ov.y = Math.max(0, Math.min(1, origY + (ev.clientY - startY) / rect.height));
              el.style.left = (ov.x * 100) + '%';
              el.style.top = (ov.y * 100) + '%';
              Ed.renderPreview();
            };
            const up = () => {
              window.removeEventListener('pointermove', move);
              window.removeEventListener('pointerup', up);
              window.removeEventListener('pointercancel', up);
              Ed.pushHistory();
              this.refreshInteractiveLayer();
            };
            window.addEventListener('pointermove', move);
            window.addEventListener('pointerup', up);
            window.addEventListener('pointercancel', up);
          });
          layer.appendChild(el);
        });
        return;
      }

      if (this.activeTab === 'redact' && !this.playing) {
        // Allow drawing new redaction by dragging on layer
        layer.style.cursor = 'crosshair';
        layer.addEventListener('pointerdown', (e) => {
          if (e.target !== layer) return;
          e.preventDefault();
          const rect = layer.getBoundingClientRect();
          const x0 = (e.clientX - rect.left) / rect.width;
          const y0 = (e.clientY - rect.top) / rect.height;
          const modeSel = this.toolPanelEl?.querySelector('[data-redact-mode]');
          const mode = modeSel ? modeSel.value : 'pixelate';

          const ghost = document.createElement('div');
          ghost.style.cssText = 'position:absolute;border:1.5px dashed #00d2ff;background:rgba(0,210,255,0.15);pointer-events:none;z-index:5';
          layer.appendChild(ghost);

          const move = (ev) => {
            const x1 = Math.max(0, Math.min(1, (ev.clientX - rect.left) / rect.width));
            const y1 = Math.max(0, Math.min(1, (ev.clientY - rect.top) / rect.height));
            const x = Math.min(x0, x1), y = Math.min(y0, y1);
            const w = Math.max(0.02, Math.abs(x1 - x0)), h = Math.max(0.02, Math.abs(y1 - y0));
            ghost.style.left = (x * 100) + '%';
            ghost.style.top = (y * 100) + '%';
            ghost.style.width = (w * 100) + '%';
            ghost.style.height = (h * 100) + '%';
          };
          const up = (ev) => {
            window.removeEventListener('pointermove', move);
            window.removeEventListener('pointerup', up);
            window.removeEventListener('pointercancel', up);
            const x1 = Math.max(0, Math.min(1, (ev.clientX - rect.left) / rect.width));
            const y1 = Math.max(0, Math.min(1, (ev.clientY - rect.top) / rect.height));
            const x = Math.min(x0, x1), y = Math.min(y0, y1);
            const w = Math.abs(x1 - x0), h = Math.abs(y1 - y0);
            ghost.remove();
            if (w > 0.02 && h > 0.02) {
              st.redactions = st.redactions || [];
              st.redactions.push({ id: 'rd_' + Date.now(), mode, x, y, w, h });
              Ed.pushHistory();
              Ed.renderPreview();
              this.refreshToolPanel();
              this.refreshInteractiveLayer();
            }
          };
          window.addEventListener('pointermove', move);
          window.addEventListener('pointerup', up);
          window.addEventListener('pointercancel', up);
        });
        return;
      }
    },

    // Output side ko resolution cap me laane ke liye scale
    _capScale() {
      const st = Editor.state;
      const side = Math.max(this.media.width * st.crop.w, this.media.height * st.crop.h);
      return Math.min(1, this.output.resolutionCap / side);
    },

    _scaleFrames(prepared, scale) {
      const w = Math.max(2, Math.round(prepared.width * scale));
      const h = Math.max(2, Math.round(prepared.height * scale));
      const src = document.createElement('canvas');
      src.width = prepared.width;
      src.height = prepared.height;
      const dst = document.createElement('canvas');
      dst.width = w;
      dst.height = h;
      const sctx = src.getContext('2d');
      const dctx = dst.getContext('2d', { willReadFrequently: true });
      for (const f of prepared.frames) {
        sctx.putImageData(new ImageData(f.rgba, prepared.width, prepared.height), 0, 0);
        dctx.drawImage(src, 0, 0, w, h);
        f.rgba = dctx.getImageData(0, 0, w, h).data;
        f.width = w;
        f.height = h;
      }
      prepared.width = w;
      prepared.height = h;
    },

    syncOutputOptions() {
      const mode = this.els.resMode?.value || 'original';
      let cap = this.output.resolutionCap || 0;
      if (mode === 'cap1080') cap = 1080;
      else if (mode === 'cap720') cap = 720;
      else if (mode === 'cap480') cap = 480;
      else if (mode === 'custom') {
        if (!cap) cap = Number(window.prompt('Max side in pixels (e.g. 1280):', '1280')) || 0;
      } else if (mode === 'original') cap = 0;

      this.output.preserveOriginal = mode === 'original';
      this.output.resolutionCap = cap;
      this.output.targetSizeMB = Math.max(0, parseFloat(this.els.targetMb?.value) || 0);
      this.output.ditherMode = this.els.dither?.value || 'anchored_hybrid';
      this.output.lossy = true;
      this.output.loop = 0;
    },

    getEffectiveOutputDims() {
      let w = this.media?.width || 640;
      let h = this.media?.height || 360;
      const st = Editor.state || Editor.defaultEditState();
      const crop = st.crop || { x: 0, y: 0, w: 1, h: 1 };
      w = Math.max(2, Math.round(w * crop.w));
      h = Math.max(2, Math.round(h * crop.h));
      if (st.rotate === 90 || st.rotate === 270) [w, h] = [h, w];

      if (this.output.resolutionCap > 0) {
        const maxSide = Math.max(w, h);
        if (maxSide > this.output.resolutionCap) {
          const scale = this.output.resolutionCap / maxSide;
          w = Math.max(2, Math.round(w * scale));
          h = Math.max(2, Math.round(h * scale));
        }
      }
      return { width: w, height: h };
    },

    computeEstimate() {
      if (!this.media) return;
      const dims = this.getEffectiveOutputDims();
      let dur = this.mode === 'video' ? (this.trimState?.durationSec || 1) : this.media.duration;
      const st = Editor.state || Editor.defaultEditState();
      dur = Math.max(0.05, dur / Math.max(0.25, st.speed || 1));
      if (st.boomerang) dur *= 2;

      const fps = this.media.fps || 24;
      const est = Bitrate.estimateGifBytes({
        width: dims.width,
        height: dims.height,
        fps,
        durationSec: dur,
        deltaFactor: 0.22,
        lossyFactor: this.output.lossy ? 0.78 : 1.0
      });

      if (this.els.estimate) {
        this.els.estimate.innerHTML =
          `Original: <b>${this.media.width}×${this.media.height}</b> · Output: <b>${dims.width}×${dims.height}</b> · ` +
          `Duration: <b>${dur.toFixed(2)}s</b> @ <b>${Math.round(fps)} fps</b><br>` +
          `Estimated size: <b>~${Bitrate.formatBytes(est)}</b> · Format: <b>GIF89a (Loop ∞)</b>` +
          (this.output.targetSizeMB ? ` · Target: <b>${this.output.targetSizeMB} MB</b>` : '');
      }
    },

    async generate() {
      if (this.processing || !this.media) return;
      this.stopPlayback();
      this.cancelProcessing();
      this.processing = true;
      this.syncOutputOptions();
      if (this.trimTimeline) this.trimState = this.trimTimeline.getRange();

      const token = ++this.loadToken;
      this.els.progressWrap.style.display = 'block';
      this.els.outputCard.style.display = 'none';
      this.els.progressFill.style.width = '1%';
      this.els.status.className = 'status-text';
      this.els.status.textContent = 'Preparing GifsLab engine...';
      this.els.generateBtn.disabled = true;
      this.els.cancelBtn.style.display = '';

      if (window.App?.requestWakeLock) await App.requestWakeLock();

      const onProgress = ({ percent, message }) => {
        if (token !== this.loadToken) return;
        this.els.progressFill.style.width = Math.min(100, percent || 0).toFixed(1) + '%';
        if (message) this.els.status.textContent = message;
      };

      try {
        const Ed = Editor;
        const st = Ed.state;

        const hasComplexEdits =
          st.rotate !== 0 || st.flipH || st.flipV || st.zoom !== 1 ||
          st.panX !== 0 || st.panY !== 0 ||
          st.speed !== 1 || st.reverse || st.boomerang ||
          (st.filters && Object.entries(Ed.defaultEditState().filters).some(([k, v]) => st.filters[k] !== v)) ||
          (st.overlays && st.overlays.length) ||
          (st.redactions && st.redactions.length) ||
          (st.crop && (st.crop.w < 0.999 || st.crop.h < 0.999 || st.crop.x > 0.001 || st.crop.y > 0.001)) ||
          (st.frameOrder && st.frameOrder.length);

        const baseName = this.output.outputName || ((this.media.name || 'gifslab').replace(/\.[^.]+$/, '') + '_gifslab.gif');
        const filename = baseName.endsWith('.gif') ? baseName : baseName + '.gif';

        let res;

        if (this.mode === 'video' && !hasComplexEdits) {
          res = await Engine.generateVideoToGif(this.media.file, {
            startSec: this.trimState.startSec,
            endSec: this.trimState.endSec,
            fps: this.media.fps || 24,
            videoMeta: {
              duration: this.media.duration,
              width: this.media.width,
              height: this.media.height,
              fps: this.media.fps || 24
            },
            resolutionCap: this.output.resolutionCap,
            targetSizeMB: this.output.targetSizeMB,
            ditherMode: this.output.ditherMode,
            ditherStrength: this.output.ditherStrength,
            lossy: this.output.lossy,
            loop: 0,
            outputName: filename
          }, onProgress);
        } else {
          let srcFrames, srcW, srcH, fps, delaysCS;

          if (this.mode === 'gif') {
            srcFrames = this.decodedFrames;
            srcW = this.media.width;
            srcH = this.media.height;
            fps = this.media.fps || 10;
            delaysCS = srcFrames.map(f => f.delayCS || 4);
          } else {
            const decoded = await Engine.decodeVideoRangeMain(this.media.file, {
              startSec: this.trimState.startSec,
              endSec: this.trimState.endSec,
              fps: this.media.fps || 24,
              maxFrames: 1800,
              maxSide: this.output.resolutionCap > 0
                ? Math.round(Math.max(this.media.width, this.media.height) * this._capScale())
                : 0,
              isCancelled: () => token !== this.loadToken
            }, (p) => onProgress({ percent: 5 + (p.percent || 0) * 0.2, message: p.message }));

            srcFrames = decoded.frames;
            srcW = decoded.width;
            srcH = decoded.height;
            fps = decoded.fps || 24;
            delaysCS = decoded.delaysCS;
          }

          const prepared = await Ed.prepareFramesForExport(srcFrames, srcW, srcH, fps, onProgress);

          // GIF source par bhi resolution cap lagao
          const cap = this.output.resolutionCap;
          if (cap > 0 && Math.max(prepared.width, prepared.height) > cap) {
            this._scaleFrames(prepared, cap / Math.max(prepared.width, prepared.height));
          }

          const targetBytes = this.output.targetSizeMB * 1024 * 1024;
          for (let attempt = 0; ; attempt++) {
            if (token !== this.loadToken) return;
            res = await Engine.encodeFramesToGif(prepared.frames, {
              width: prepared.width,
              height: prepared.height,
              fps,
              delaysCS: prepared.frames.map(f => f.delayCS),
              loop: 0,
              ditherMode: this.output.ditherMode,
              ditherStrength: this.output.ditherStrength,
              lossy: this.output.lossy,
              filename
            }, onProgress);
            if (!targetBytes || res.size <= targetBytes * 1.05 || attempt >= 3) break;
            this._scaleFrames(prepared, Math.sqrt(targetBytes / res.size) * 0.95);
          }
        }

        if (token !== this.loadToken) return;

        this.result = res;
        this._resultUrl = URL.createObjectURL(res.blob);
        this.els.resultImg.src = this._resultUrl;
        this.els.outSize.textContent = Bitrate.formatBytes(res.size);
        this.els.outRes.textContent = `${res.width}×${res.height}`;
        this.els.outDur.textContent = (res.duration || 0).toFixed(2) + 's';
        this.els.outFps.textContent = Math.round(res.fps || 24);
        this.els.outFrames.textContent = String(res.frameCount || '—');
        this.els.outLoop.textContent = '∞';
        this.els.outputCard.style.display = 'block';
        this.els.progressFill.style.width = '100%';
        this.els.status.textContent = '✅ GIF generated (Loop ∞) · ' + Bitrate.formatBytes(res.size);

        if (window.App?.toast) App.toast('GIF ready: ' + Bitrate.formatBytes(res.size), 'success');
      } catch (err) {
        if (err.name === 'AbortError') {
          this.els.status.textContent = 'Cancelled.';
        } else {
          console.error(err);
          this.els.status.className = 'status-text err';
          this.els.status.textContent = '❌ ' + (err.message || 'Generation failed');
          if (window.App?.toast) App.toast('Generate failed: ' + err.message, 'error');
        }
      } finally {
        this.processing = false;
        this.els.generateBtn.disabled = false;
        this.els.cancelBtn.style.display = 'none';
        if (window.App?.releaseWakeLock) App.releaseWakeLock();
      }
    },

    cancelProcessing() {
      if (this.processing) {
        if (Engine?.cancel) Engine.cancel();
        this.loadToken++;
        this.processing = false;
        if (this.els.generateBtn) this.els.generateBtn.disabled = false;
        if (this.els.status) this.els.status.textContent = 'Cancelled.';
      }
    },

    async saveToLibrary() {
      if (!this.result) return;
      const doSave = async (folderId) => {
        const id = await window.GifsLabIDB.savePreview(folderId, this.result.filename, this.result.blob, {
          duration: this.result.duration,
          previewDur: this.result.duration,
          fps: this.result.fps,
          width: this.result.width,
          height: this.result.height,
          format: 'gif',
          loop: 0,
          source: this.mode
        });
        if (window.App?.toast) App.toast('Saved to Library (folder #' + folderId + ')', 'success');
        return id;
      };

      if (window.App?.openFolderModal) {
        window.App.openFolderModal('save', doSave);
      } else {
        const name = prompt('Custom folder name:', 'My GIFs') || 'My GIFs';
        const folders = await window.GifsLabIDB.getFolders();
        const folder = folders.find(f => f.name === name);
        const fid = folder ? folder.id : await window.GifsLabIDB.createFolder(name);
        await doSave(fid);
      }
    },

    async saveToGallery() {
      if (!this.result) return;
      const customFolder = prompt('Gallery folder (leave blank for Movies/GifsLab):', '') || '';
      const bridge = window.GifsLabPhpBridge || window.EnginePhpBridge;
      if (bridge?.saveToGallery) {
        const res = await bridge.saveToGallery(this.result.blob, this.result.filename, customFolder);
        if (res && res.ok) {
          if (window.App?.toast) App.toast('Saved to Gallery: ' + (res.path || this.result.filename), 'success');
          return;
        }
      }
      if (window.App?.downloadBlob) await App.downloadBlob(this.result.blob, this.result.filename);
      else this.fallbackDownload();
    },

    downloadResult() {
      if (!this.result) return;
      if (window.App?.downloadBlob) return App.downloadBlob(this.result.blob, this.result.filename);
      this.fallbackDownload();
    },

    fallbackDownload() {
      if (!this._resultUrl) return;
      const a = document.createElement('a');
      a.href = this._resultUrl;
      a.download = this.result.filename || 'gifslab.gif';
      document.body.appendChild(a);
      a.click();
      setTimeout(() => a.remove(), 1000);
    },

    shareResult() {
      if (!this.result) return;
      if (window.App?.tryShare) {
        if (!App.tryShare(this.result.blob, this.result.filename)) {
          if (window.App?.toast) App.toast('Share not supported. Use Download.', 'error');
        }
        return;
      }
      try {
        const file = new File([this.result.blob], this.result.filename, { type: 'image/gif' });
        if (navigator.canShare && navigator.canShare({ files: [file] })) {
          navigator.share({ files: [file], title: this.result.filename }).catch(() => {});
        } else if (window.App?.toast) App.toast('Share not supported here.', 'error');
      } catch (e) {}
    },

    cleanupMedia() {
      this.stopPlayback();
      if (this.trimTimeline) {
        this.trimTimeline.destroy();
        this.trimTimeline = null;
}
      if (this._objectUrl) {
        try { URL.revokeObjectURL(this._objectUrl); } catch (e) {}
        this._objectUrl = null;
      }
      if (this._resultUrl) {
        try { URL.revokeObjectURL(this._resultUrl); } catch (e) {}
        this._resultUrl = null;
      }
      if (this.els.video) {
        try {
          this.els.video.pause();
          this.els.video.removeAttribute('src');
          this.els.video.load();
        } catch (e) {}
      }
      this.decodedFrames = null;
      this._reversePreviewCache = null;
      this.processing = false;
      if (this.interactiveLayer) this.interactiveLayer.innerHTML = '';
    }
  };

  root.GifsLabWorkspace = Workspace;
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => Workspace.init());
  } else {
    setTimeout(() => Workspace.init(), 0);
  }
})(window);
