(function (root) {
  const $ = id => document.getElementById(id);
  const Engine = root.GifsLabEngine;
  const Bitrate = root.GifsLabBitrate;

  const CameraUI = {
    _inited: false,
    stream: null,
    facingMode: 'environment',
    mirror: false,
    recording: false,
    frames: [],
    result: null,
    _resultUrl: null,
    els: {},

    ensureScreen() {
      let screen = $('screen-camera');
      if (!screen) {
        screen = document.createElement('div');
        screen.id = 'screen-camera';
        screen.className = 'screen';
        document.body.appendChild(screen);
      }

      if (!screen.dataset.ready) {
        screen.innerHTML = `
          <div class="topbar">
            <button class="back-btn" data-cam-back>← Back</button>
            <div class="topbar-brand"><img src="favicon.png" alt="GifsLab"><span>GifsLab</span></div>
          </div>
          <h2 class="screen-title">Camera → Loop GIF</h2>

          <section class="card">
            <div style="background:#0a0f18;border:1px solid #26344e;border-radius:11px;overflow:hidden;position:relative;min-height:180px">
              <video data-cam-video playsinline muted autoplay style="width:100%;max-height:320px;object-fit:contain;display:block;background:#000;transform:scaleX(-1)"></video>
              <div data-cam-countdown style="position:absolute;inset:0;display:none;align-items:center;justify-content:center;font-size:48px;font-weight:800;color:#fff;background:rgba(0,0,0,.35)"></div>
            </div>

            <div class="grid-2" style="margin-top:10px">
              <div class="field"><label>FPS</label>
                <select data-cam-fps>
                  <option value="5">5 fps</option>
                  <option value="10" selected>10 fps</option>
                  <option value="15">15 fps</option>
                  <option value="20">20 fps</option>
                  <option value="24">24 fps</option>
                  <option value="30">30 fps</option>
                </select>
              </div>
              <div class="field"><label>Duration</label>
                <select data-cam-dur>
                  <option value="2">2s clip</option>
                  <option value="3" selected>3s clip</option>
                  <option value="5">5s clip</option>
                  <option value="10">10s clip</option>
                </select>
              </div>
            </div>

            <div class="btn-row" style="margin-top:10px">
              <button class="btn btn-secondary" data-cam-switch>🔄 Switch Cam</button>
              <button class="btn btn-primary" data-cam-record>⏺ Capture Loop GIF</button>
              <button class="btn btn-secondary" data-cam-stop disabled>⏹ Stop</button>
            </div>

            <div class="progress-wrap" data-cam-progress style="display:none">
              <div class="progress-bar-bg"><div class="progress-fill" data-cam-fill></div></div>
              <div class="status-text" data-cam-status>Ready</div>
            </div>
          </section>

          <section class="card" data-cam-output style="display:none">
            <div class="card-title"><span class="step-badge">✓</span> Camera GIF (Loop ∞)</div>
            <div style="text-align:center;background:#0a0f18;border-radius:10px;padding:8px">
              <img data-cam-result alt="Camera GIF" style="max-width:100%;max-height:280px;border-radius:8px;display:inline-block">
            </div>
            <div class="btn-row" style="margin-top:8px">
              <button class="btn btn-primary" data-cam-save-lib>💾 Save Library</button>
              <button class="btn btn-secondary" data-cam-gallery>📱 Gallery</button>
              <button class="btn btn-secondary" data-cam-download>⬇ Download</button>
            </div>
          </section>
        `;
        screen.dataset.ready = '1';
      }

      this.els = {
        screen,
        video: screen.querySelector('[data-cam-video]'),
        countdown: screen.querySelector('[data-cam-countdown]'),
        fps: screen.querySelector('[data-cam-fps]'),
        dur: screen.querySelector('[data-cam-dur]'),
        switchBtn: screen.querySelector('[data-cam-switch]'),
        recordBtn: screen.querySelector('[data-cam-record]'),
        stopBtn: screen.querySelector('[data-cam-stop]'),
        progress: screen.querySelector('[data-cam-progress]'),
        fill: screen.querySelector('[data-cam-fill]'),
        status: screen.querySelector('[data-cam-status]'),
        output: screen.querySelector('[data-cam-output]'),
        result: screen.querySelector('[data-cam-result]')
      };

      return screen;
    },

    init() {
      if (this._inited) return this;
      this._inited = true;
      const screen = this.ensureScreen();

      screen.querySelector('[data-cam-back]')?.addEventListener('click', () => {
        this.stopCamera();
        if (window.App?.internalBack) App.internalBack();
      });

      this.els.switchBtn?.addEventListener('click', () => {
        this.facingMode = this.facingMode === 'environment' ? 'user' : 'environment';
        this.mirror = this.facingMode === 'user';
        this.els.video.style.transform = this.mirror ? 'scaleX(-1)' : 'none';
        this.open();
      });

      this.els.recordBtn?.addEventListener('click', () => this.startCapture());
      this.els.stopBtn?.addEventListener('click', () => this.stopCapture());
      screen.querySelector('[data-cam-save-lib]')?.addEventListener('click', () => this.saveLibrary());
      screen.querySelector('[data-cam-gallery]')?.addEventListener('click', () => this.saveGallery());
      screen.querySelector('[data-cam-download]')?.addEventListener('click', () => this.download());

      return this;
    },

    async open() {
      this.ensureScreen();
      try {
        this.stopCamera();
        this.stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: this.facingMode },
            width: { ideal: 1280 },
            height: { ideal: 720 },
            frameRate: { ideal: 30 }
          },
          audio: false
        });

        const v = this.els.video;
        v.srcObject = this.stream;
        v.muted = true;
        v.playsInline = true;
        v.style.transform = this.facingMode === 'user' ? 'scaleX(-1)' : 'none';

        await new Promise((resolve) => {
          if (v.readyState >= 2 && v.videoWidth > 0) return resolve();
          const onReady = () => { cleanup(); resolve(); };
          const cleanup = () => {
            v.removeEventListener('loadeddata', onReady);
            v.removeEventListener('canplay', onReady);
          };
          v.addEventListener('loadeddata', onReady);
          v.addEventListener('canplay', onReady);
          setTimeout(() => { cleanup(); resolve(); }, 1500);
        });

        await v.play().catch(() => {});
      } catch (err) {
        if (window.App?.toast) App.toast('Camera error: ' + err.message, 'error');
      }
    },

    stopCamera() {
      if (this.stream) {
        this.stream.getTracks().forEach(t => { try { t.stop(); } catch (e) {} });
        this.stream = null;
      }
    },

    async startCapture() {
      if (this.recording || !this.stream) return;

      const v = this.els.video;
      if (!v.videoWidth || !v.videoHeight) {
        try {
          await new Promise(res => {
            const onReady = () => res();
            v.addEventListener('loadeddata', onReady, { once: true });
            setTimeout(res, 1200);
          });
        } catch (e) {}
      }

      if (!v.videoWidth || !v.videoHeight) {
        if (window.App?.toast) App.toast('Camera not ready. Please wait and try again.', 'error');
        return;
      }

      const fps = parseInt(this.els.fps.value, 10) || 10;
      const duration = parseInt(this.els.dur.value, 10) || 3;
      const totalFrames = Math.max(2, Math.round(fps * duration));

      this.frames = [];
      this.recording = true;
      this.els.recordBtn.disabled = true;
      this.els.stopBtn.disabled = false;
      this.els.output.style.display = 'none';
      this.els.progress.style.display = 'block';
      this.els.fill.style.width = '0%';
      this.els.status.className = 'status-text';
      this.els.status.textContent = 'Preparing camera...';

      await new Promise(r => setTimeout(r, 120));

      for (let c = 3; c > 0; c--) {
        if (!this.recording) break;
        this.els.countdown.style.display = 'flex';
        this.els.countdown.textContent = String(c);
        await new Promise(r => setTimeout(r, 650));
      }
      this.els.countdown.style.display = 'none';

      if (!this.recording) {
        this.els.recordBtn.disabled = false;
        this.els.stopBtn.disabled = true;
        return;
      }

      const w = v.videoWidth;
      const h = v.videoHeight;
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });

      if (v.paused) {
        try { await v.play(); } catch (e) {}
      }

      const interval = 1000 / fps;
      let nextTick = performance.now();

      for (let i = 0; i < totalFrames && this.recording; i++) {
        nextTick += interval;

        try {
          ctx.drawImage(v, 0, 0, w, h);
          const id = ctx.getImageData(0, 0, w, h);
          this.frames.push({
            index: i,
            rgba: new Uint8ClampedArray(id.data),
            width: w,
            height: h,
            delayCS: Math.max(2, Math.round(100 / fps))
          });
        } catch (e) {}

        this.els.fill.style.width = ((i + 1) / totalFrames * 100).toFixed(1) + '%';
        this.els.status.textContent = `Capturing frame ${i + 1}/${totalFrames}`;

        const wait = Math.max(0, nextTick - performance.now());
        await new Promise(r => setTimeout(r, wait));
      }

      this.recording = false;
      this.els.stopBtn.disabled = true;

      if (!this.frames.length) {
        this.els.recordBtn.disabled = false;
        this.els.status.textContent = 'No frames captured.';
        if (window.App?.toast) App.toast('Camera capture failed. Try again.', 'error');
        return;
      }

      try {
        this.els.status.textContent = 'Encoding Loop GIF...';

        const res = await Engine.encodeFramesToGif(this.frames, {
          width: w,
          height: h,
          fps,
          delaysCS: this.frames.map(f => f.delayCS),
          loop: 0,
          ditherMode: 'anchored_hybrid',
          ditherStrength: 0.85,
          lossy: true,
          filename: 'camera_gifslab.gif'
        }, ({ percent, message }) => {
          this.els.fill.style.width = Math.max(30, percent || 0).toFixed(1) + '%';
          if (message) this.els.status.textContent = message;
        });

        if (this._resultUrl) {
          try { URL.revokeObjectURL(this._resultUrl); } catch (e) {}
        }

        this.result = res;
        this._resultUrl = URL.createObjectURL(res.blob);
        this.els.result.src = this._resultUrl;
        this.els.output.style.display = 'block';
        this.els.fill.style.width = '100%';
        this.els.status.textContent = '✅ Camera GIF ready: ' + Bitrate.formatBytes(res.size);

        if (window.App?.toast) App.toast('Camera GIF ready: ' + Bitrate.formatBytes(res.size), 'success');
      } catch (err) {
        console.error(err);
        this.els.status.className = 'status-text err';
        this.els.status.textContent = '❌ ' + (err.message || 'Encode failed');
        if (window.App?.toast) App.toast('Camera GIF failed: ' + err.message, 'error');
      } finally {
        this.els.recordBtn.disabled = false;
      }
    },

    stopCapture() {
      this.recording = false;
      this.els.stopBtn.disabled = true;
    },

    saveLibrary() {
      if (!this.result) return;
      const doSave = async (fid) => {
        await root.GifsLabIDB.savePreview(fid, this.result.filename, this.result.blob, {
          duration: this.result.duration,
          width: this.result.width,
          height: this.result.height,
          format: 'gif',
          loop: 0
        });
        if (window.App?.toast) App.toast('Saved camera GIF to Library', 'success');
      };
      if (window.App?.openFolderModal) window.App.openFolderModal('save', doSave);
      else root.GifsLabIDB.createFolder('Camera GIFs').then(doSave);
    },

    async saveGallery() {
      if (!this.result) return;
      if (root.GifsLabPhpBridge?.saveToGallery) {
        const res = await root.GifsLabPhpBridge.saveToGallery(this.result.blob, this.result.filename);
        if (res?.ok) {
          if (window.App?.toast) App.toast('Saved to Gallery: ' + res.path, 'success');
          return;
        }
      }
      this.download();
    },

    download() {
      if (!this.result) return;
      const url = this._resultUrl || URL.createObjectURL(this.result.blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = this.result.filename || 'camera_gifslab.gif';
      document.body.appendChild(a);
      a.click();
      setTimeout(() => a.remove(), 1000);
    }
  };

  root.GifsLabCameraUI = CameraUI;
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => CameraUI.init());
  } else {
    setTimeout(() => CameraUI.init(), 0);
  }
})(window);
