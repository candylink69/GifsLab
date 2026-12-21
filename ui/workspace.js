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
    isPlaying: false,
    canvas: null,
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
    activeTab: 'trim',
    els: {},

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

        <section class="card">
          <div style="position:relative;background:#0a0f18;border:1px solid #26344e;border-radius:11px;overflow:hidden;display:flex;align-items:center;justify-content:center;min-height:170px">
            <video data-ws-video playsinline muted style="width:100%;max-height:300px;display:block;object-fit:contain"></video>
            <canvas data-ws-canvas style="width:100%;max-height:300px;display:none;object-fit:contain"></canvas>
            <div style="position:absolute;left:8px;top:8px;background:rgba(7,10,16,.72);padding:4px 8px;border-radius:6px;font-size:11px;color:#7dd3fc" data-ws-badge>—</div>
            <div style="position:absolute;right:8px;bottom:8px;display:flex;gap:6px">
              <button class="mini-btn" data-ws-play-toggle style="background:rgba(7,10,16,.78)">▶</button>
            </div>
          </div>
        </section>

        <section class="card" data-ws-trim-card>
          <div class="card-title"><span class="step-badge">1</span> Timeline & Trim (Full Video · Zoomable · Frame Accurate)</div>
          <div id="wsTrimTimeline"></div>
        </section>

        <section class="card">
          <div class="card-title"><span class="step-badge">2</span> Editing Tools</div>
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
      this.toolPanelEl = this.els.toolPanel;
      this.videoEl = this.els.video;
    },

    bindShell() {
      const s = this.els.screen;
      if (s._wsBound) return;
      s._wsBound = true;

      s.querySelector('[data-ws-back]')?.addEventListener('click', () => {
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
          this.highlightTab();
          Tools.render(this.activeTab);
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

      this.els.outputCard.style.display = 'none';
      this.els.trimCard.style.display = 'block';
      this.els.video.style.display = 'block';
      this.els.canvas.style.display = 'none';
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
        try {
          fps = await Engine.probeVideoFps(v);
        } catch (e) {}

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
          endSec: Math.min(Math.max(0.5, 2), duration),
          onChange: (r) => {
            this.trimState = r;
            this.computeEstimate();
          }
        }).mount();

        this.trimTimeline.setDuration(duration, fps);
        const defEnd = Math.min(duration, Math.max(0.5, Math.min(2, duration)));
        this.trimTimeline.setRange(0, defEnd);
        this.trimState = this.trimTimeline.getRange();

        Editor.init(this);
        Editor.pushHistory();
        this.highlightTab();
        Tools.render(this.activeTab);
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

      this.els.outputCard.style.display = 'none';
      this.els.video.style.display = 'none';
      this.els.canvas.style.display = 'block';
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
        Editor.pushHistory();
        Editor.renderPreview();
        this.highlightTab();
        Tools.render(this.activeTab);
        this.computeEstimate();
        this.els.generateBtn.disabled = false;
      } catch (err) {
        console.error(err);
        this.els.badge.textContent = '❌ ' + err.message;
        if (window.App?.toast) App.toast('GIF decode failed: ' + err.message, 'error');
      }
    },

    togglePlay() {
      if (this.mode === 'video') {
        const v = this.els.video;
        if (v.paused) {
          v.play().catch(() => {});
          this.els.playToggle.textContent = '⏸';
        } else {
          v.pause();
          this.els.playToggle.textContent = '▶';
        }
      } else {
        this.isPlaying = !this.isPlaying;
        this.els.playToggle.textContent = this.isPlaying ? '⏸' : '▶';
        if (this.isPlaying) {
          Editor.renderPreview();
          Editor.startPlaybackLoop();
        } else {
          Editor.stopPlaybackLoop();
        }
      }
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

    syncOutputOptions() {
      const mode = this.els.resMode?.value || 'original';
      let cap = 0;

      if (mode === 'cap1080') cap = 1080;
      else if (mode === 'cap720') cap = 720;
      else if (mode === 'cap480') cap = 480;
      else if (mode === 'custom') cap = Number(window.prompt('Max side in pixels (e.g. 1280):', '1280')) || 0;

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
      let dur = this.mode === 'video' ? this.trimState.durationSec : this.media.duration;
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
      this.cancelProcessing();
      this.processing = true;
      this.syncOutputOptions();
      const token = ++this.loadToken;

      this.els.progressWrap.style.display = 'block';
      this.els.outputCard.style.display = 'none';
      this.els.progressFill.style.width = '1%';
      this.els.status.className = 'status-text';
      this.els.status.textContent = 'Preparing GifsLab engine...';
      this.els.generateBtn.disabled = true;

      if (window.App?.requestWakeLock) await App.requestWakeLock();

      const onProgress = ({ percent, message }) => {
        if (token !== this.loadToken) return;
        this.els.progressFill.style.width = Math.min(100, percent || 0).toFixed(1) + '%';
        if (message) this.els.status.textContent = message;
      };

      try {
        const Ed = Editor;
        const st = Ed.state;

        const hasComplexEdits = st.rotate !== 0 || st.flipH || st.flipV || st.zoom !== 1 ||
          st.speed !== 1 || st.reverse || st.boomerang ||
          (st.filters && Object.values(st.filters).some(v => v !== 100 && v !== 0)) ||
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
              maxFrames: 1800
            }, (p) => onProgress({ percent: 5 + (p.percent || 0) * 0.2, message: p.message }));

            srcFrames = decoded.frames;
            srcW = decoded.width;
            srcH = decoded.height;
            fps = decoded.fps || 24;
            delaysCS = decoded.delaysCS;
          }

          const prepared = await Ed.prepareFramesForExport(srcFrames, srcW, srcH, fps, onProgress);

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
      if (this.trimTimeline) {
        this.trimTimeline.destroy();
        this.trimTimeline = null;
      }
      Editor.stopPlaybackLoop();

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
      this.isPlaying = false;
      this.processing = false;
    }
  };

  root.GifsLabWorkspace = Workspace;
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => Workspace.init());
  } else {
    setTimeout(() => Workspace.init(), 0);
  }
})(window);
