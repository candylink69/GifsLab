(function (root) {
  const $ = id => document.getElementById(id);
  const Engine = root.GifsLabEngine;
  const Bitrate = root.GifsLabBitrate;

  const GifToVideoUI = {
    gifFile: null,
    gifBlob: null,
    decoded: null,
    audioFile: null,
    processing: false,
    els: {},

    ensureScreen() {
      let screen = $('screen-gif-to-video');
      if (!screen) {
        screen = document.createElement('div');
        screen.id = 'screen-gif-to-video';
        screen.className = 'screen';
        document.body.appendChild(screen);
      }
      if (screen.dataset.ready) return screen;
      screen.innerHTML = `
        <div class="topbar">
          <button class="back-btn" data-gtv-back>← Back</button>
          <div class="topbar-brand"><img src="favicon.png" alt="GifsLab"><span>GifsLab</span></div>
        </div>
        <h2 class="screen-title">GIF → Video (MP4 / WebM + Optional Audio)</h2>
        <section class="card">
          <div class="card-title"><span class="step-badge">1</span> Select GIF</div>
          <label class="upload-zone">
            <input type="file" data-gtv-input accept="image/gif">
            <div class="upload-icon">🔄</div>
            <div class="upload-label">Tap to Choose GIF File</div>
            <div class="upload-sub">Converts loop GIF into MP4/WebM video</div>
          </label>
          <div data-gtv-info class="file-info" style="display:none"></div>
        </section>
        <section class="card">
          <div class="card-title"><span class="step-badge">2</span> Output Options</div>
          <div class="grid-2">
            <div class="field">
              <label>Container / Codec</label>
              <select data-gtv-container>
                <option value="mp4">MP4 (H.264)</option>
                <option value="webm">WebM (VP8/VP9)</option>
              </select>
            </div>
            <div class="field">
              <label>Resolution</label>
              <select data-gtv-res>
                <option value="original">Original</option>
                <option value="1080">1080p</option>
                <option value="720">720p</option>
                <option value="480">480p</option>
              </select>
            </div>
          </div>
          <div class="field" style="margin-top:8px">
            <label>Optional Audio Track (MP3/WAV/M4A)</label>
            <input type="file" data-gtv-audio accept="audio/*">
          </div>
          <div class="summary-box" data-gtv-summary style="margin-top:10px">Select a GIF to continue.</div>
          <button class="btn btn-primary" data-gtv-convert disabled>⚡ Convert to Video</button>
          <div class="progress-wrap" data-gtv-progress style="display:none">
            <div class="progress-bar-bg"><div class="progress-fill" data-gtv-fill></div></div>
            <div class="status-text" data-gtv-status>Ready</div>
          </div>
        </section>
        <section class="card" data-gtv-output style="display:none">
          <div class="card-title"><span class="step-badge">✓</span> Generated Video</div>
          <video data-gtv-video controls playsinline loop style="width:100%;max-height:300px;border-radius:10px;background:#000"></video>
          <div class="btn-row" style="margin-top:8px">
            <button class="btn btn-primary" data-gtv-gallery>📱 Save Gallery</button>
            <button class="btn btn-secondary" data-gtv-download>⬇ Download</button>
            <button class="btn btn-secondary" data-gtv-share>📤 Share</button>
          </div>
        </section>
      `;
      screen.dataset.ready = '1';
      return screen;
    },

    init() {
      const screen = this.ensureScreen();
      this.els = {
        screen,
        input: screen.querySelector('[data-gtv-input]'),
        info: screen.querySelector('[data-gtv-info]'),
        container: screen.querySelector('[data-gtv-container]'),
        res: screen.querySelector('[data-gtv-res]'),
        audio: screen.querySelector('[data-gtv-audio]'),
        summary: screen.querySelector('[data-gtv-summary]'),
        convertBtn: screen.querySelector('[data-gtv-convert]'),
        progress: screen.querySelector('[data-gtv-progress]'),
        fill: screen.querySelector('[data-gtv-fill]'),
        status: screen.querySelector('[data-gtv-status]'),
        output: screen.querySelector('[data-gtv-output]'),
        video: screen.querySelector('[data-gtv-video]')
      };

      screen.querySelector('[data-gtv-back]')?.addEventListener('click', () => {
        if (window.App?.internalBack) App.internalBack();
      });
      this.els.input?.addEventListener('change', async e => {
        const f = e.target.files?.[0]; e.target.value = '';
        if (f) await this.loadFile(f);
      });
      this.els.audio?.addEventListener('change', e => {
        this.audioFile = e.target.files?.[0] || null;
      });
      this.els.convertBtn?.addEventListener('click', () => this.convert());
      screen.querySelector('[data-gtv-gallery]')?.addEventListener('click', () => this.saveGallery());
      screen.querySelector('[data-gtv-download]')?.addEventListener('click', () => this.download());
      screen.querySelector('[data-gtv-share]')?.addEventListener('click', () => this.share());
      return this;
    },

    open() {
      this.ensureScreen();
      return this;
    },

    async loadFile(file) {
      this.gifFile = file;
      this.gifBlob = file;
      this.els.convertBtn.disabled = true;
      this.els.info.style.display = 'block';
      this.els.info.textContent = 'Decoding GIF...';
      try {
        const decoded = await Engine.decodeGif(file);
        this.decoded = decoded;
        const dur = decoded.frames.reduce((a, f) => a + (f.delayCS || 4), 0) / 100;
        this.els.info.innerHTML = `<div class="file-name">${file.name}</div>
          <div class="meta-row">
            <div class="meta-pill">Frames: <b>${decoded.frames.length}</b></div>
            <div class="meta-pill">Size: <b>${Bitrate.formatBytes(file.size)}</b></div>
            <div class="meta-pill">Resolution: <b>${decoded.width}×${decoded.height}</b></div>
            <div class="meta-pill">Duration: <b>${dur.toFixed(2)}s</b></div>
          </div>`;
        this.els.summary.textContent = `Ready to convert ${decoded.width}×${decoded.height} GIF (${decoded.frames.length} frames, ${dur.toFixed(2)}s).`;
        this.els.convertBtn.disabled = false;
      } catch (err) {
        this.els.info.textContent = '❌ ' + err.message;
      }
    },

    async convert() {
      if (!this.gifBlob || this.processing) return;
      this.processing = true;
      this.els.convertBtn.disabled = true;
      this.els.output.style.display = 'none';
      this.els.progress.style.display = 'block';
      this.els.fill.style.width = '1%';
      this.els.status.textContent = 'Converting GIF to video...';

      let w = this.decoded.width, h = this.decoded.height;
      const resMode = this.els.res.value;
      if (resMode !== 'original') {
        const cap = Number(resMode);
        const maxSide = Math.max(w, h);
        if (maxSide > cap) {
          const scale = cap / maxSide;
          w = Math.max(2, Math.round(w * scale / 2) * 2);
          h = Math.max(2, Math.round(h * scale / 2) * 2);
        }
      }

      try {
        const res = await Engine.gifToVideo(this.gifBlob, {
          container: this.els.container.value || 'mp4',
          width: w,
          height: h,
          fps: 24,
          audioBlob: this.audioFile,
          filename: 'gifslab_video.' + (this.els.container.value || 'mp4')
        }, ({ percent, message }) => {
          this.els.fill.style.width = Math.min(100, percent || 0).toFixed(1) + '%';
          if (message) this.els.status.textContent = message;
        });

        this.result = res;
        this._url = URL.createObjectURL(res.blob);
        this.els.video.src = this._url;
        this.els.output.style.display = 'block';
        this.els.fill.style.width = '100%';
        this.els.status.textContent = '✅ Video ready: ' + Bitrate.formatBytes(res.size);
      } catch (err) {
        console.error(err);
        this.els.status.textContent = '❌ ' + (err.message || 'Convert failed');
      } finally {
        this.processing = false;
        this.els.convertBtn.disabled = false;
      }
    },

    async saveGallery() {
      if (!this.result) return;
      if (root.GifsLabPhpBridge?.saveToGallery) {
        const res = await root.GifsLabPhpBridge.saveToGallery(this.result.blob, this.result.filename);
        if (res?.ok) { if (window.App?.toast) App.toast('Saved to Gallery: ' + res.path, 'success'); return; }
      }
      this.download();
    },

    download() {
      if (!this.result) return;
      const a = document.createElement('a');
      a.href = this._url || URL.createObjectURL(this.result.blob);
      a.download = this.result.filename;
      document.body.appendChild(a); a.click(); setTimeout(() => a.remove(), 1000);
    },

    share() {
      if (!this.result) return;
      try {
        const file = new File([this.result.blob], this.result.filename, { type: this.result.blob.type || 'video/mp4' });
        if (navigator.canShare && navigator.canShare({ files: [file] })) {
          navigator.share({ files: [file], title: this.result.filename }).catch(() => {});
        } else if (window.App?.toast) App.toast('Share not supported. Use Download.', 'error');
      } catch (e) {}
    }
  };

  root.GifsLabGifToVideoUI = GifToVideoUI;
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => GifToVideoUI.init());
  else setTimeout(() => GifToVideoUI.init(), 0);
})(window);
