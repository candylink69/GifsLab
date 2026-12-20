(function (root) {
  const $ = id => document.getElementById(id);
  const Engine = root.GifsLabEngine;
  const Bitrate = root.GifsLabBitrate;
  const Presets = root.GifsLabPresets;

  const CompressUI = {
    file: null,
    decoded: null,
    processing: false,
    els: {},

    ensureScreen() {
      let screen = $('screen-compress');
      if (!screen) {
        screen = document.createElement('div');
        screen.id = 'screen-compress';
        screen.className = 'screen';
        document.body.appendChild(screen);
      }
      if (screen.dataset.ready) return screen;

      const platformOptions = (Presets?.PLATFORMS || []).map(p =>
        `<option value="${p.id}">${p.name}</option>`
      ).join('');

      screen.innerHTML = `
        <div class="topbar">
          <button class="back-btn" data-cmp-back>← Back</button>
          <div class="topbar-brand"><img src="favicon.png" alt="GifsLab"><span>GifsLab</span></div>
        </div>
        <h2 class="screen-title">Compress GIF (Target Size / Palette Optimizer)</h2>
        <section class="card">
          <div class="card-title"><span class="step-badge">1</span> Select GIF</div>
          <label class="upload-zone">
            <input type="file" data-cmp-input accept="image/gif">
            <div class="upload-icon">🗜️</div>
            <div class="upload-label">Tap to Choose GIF to Compress</div>
          </label>
          <div data-cmp-info class="file-info" style="display:none"></div>
        </section>
        <section class="card">
          <div class="card-title"><span class="step-badge">2</span> Compression Settings</div>
          <div class="field">
            <label>Platform / Size Preset</label>
            <select data-cmp-preset>${platformOptions}</select>
          </div>
          <div class="grid-2" style="margin-top:8px">
            <div class="field"><label>Target Size (MB, optional)</label><input type="number" data-cmp-target min="0" step="0.1" placeholder="Auto"></div>
            <div class="field"><label>Max Side (px, optional)</label><input type="number" data-cmp-maxside min="0" step="16" placeholder="Original"></div>
          </div>
          <div class="grid-2" style="margin-top:8px">
            <div class="field"><label>Colors</label>
              <select data-cmp-colors>
                <option value="255">256 (Max Quality)</option>
                <option value="128">128 Colors</option>
                <option value="64">64 Colors (Smaller)</option>
              </select>
            </div>
            <div class="field"><label>Dithering</label>
              <select data-cmp-dither>
                <option value="anchored_hybrid">Anchored Hybrid</option>
                <option value="blue_noise">Blue Noise Ordered</option>
                <option value="none">None (Smallest)</option>
              </select>
            </div>
          </div>
          <div class="summary-box" data-cmp-summary style="margin-top:10px">Select a GIF to see optimization details.</div>
          <button class="btn btn-primary" data-cmp-run disabled>🗜 Compress GIF</button>
          <div class="progress-wrap" data-cmp-progress style="display:none">
            <div class="progress-bar-bg"><div class="progress-fill" data-cmp-fill"></div></div>
            <div class="status-text" data-cmp-status>Ready</div>
          </div>
        </section>
        <section class="card" data-cmp-output style="display:none">
          <div class="card-title"><span class="step-badge">✓</span> Compressed Result</div>
          <div style="text-align:center;background:#0a0f18;border-radius:10px;padding:8px">
            <img data-cmp-result style="max-width:100%;max-height:280px;border-radius:8px">
          </div>
          <div class="summary-box" data-cmp-compare style="margin-top:8px"></div>
          <div class="btn-row" style="margin-top:8px">
            <button class="btn btn-primary" data-cmp-lib>💾 Save Library</button>
            <button class="btn btn-secondary" data-cmp-gallery>📱 Gallery</button>
            <button class="btn btn-secondary" data-cmp-download>⬇ Download</button>
            <button class="btn btn-secondary" data-cmp-share>📤 Share</button>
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
        input: screen.querySelector('[data-cmp-input]'),
        info: screen.querySelector('[data-cmp-info]'),
        preset: screen.querySelector('[data-cmp-preset]'),
        target: screen.querySelector('[data-cmp-target]'),
        maxside: screen.querySelector('[data-cmp-maxside]'),
        colors: screen.querySelector('[data-cmp-colors]'),
        dither: screen.querySelector('[data-cmp-dither]'),
        summary: screen.querySelector('[data-cmp-summary]'),
        runBtn: screen.querySelector('[data-cmp-run]'),
        progress: screen.querySelector('[data-cmp-progress]'),
        fill: screen.querySelector('[data-cmp-fill]'),
        status: screen.querySelector('[data-cmp-status]'),
        output: screen.querySelector('[data-cmp-output]'),
        result: screen.querySelector('[data-cmp-result]'),
        compare: screen.querySelector('[data-cmp-compare]')
      };

      screen.querySelector('[data-cmp-back]')?.addEventListener('click', () => {
        if (window.App?.internalBack) App.internalBack();
      });
      this.els.input?.addEventListener('change', async e => {
        const f = e.target.files?.[0]; e.target.value = '';
        if (f) await this.loadFile(f);
      });
      this.els.preset?.addEventListener('change', () => this.applyPreset());
      this.els.runBtn?.addEventListener('click', () => this.run());
      screen.querySelector('[data-cmp-lib]')?.addEventListener('click', () => this.saveLibrary());
      screen.querySelector('[data-cmp-gallery]')?.addEventListener('click', () => this.saveGallery());
      screen.querySelector('[data-cmp-download]')?.addEventListener('click', () => this.download());
      screen.querySelector('[data-cmp-share]')?.addEventListener('click', () => this.share());
      return this;
    },

    open() {
      this.ensureScreen();
      return this;
    },

    applyPreset() {
      const id = this.els.preset.value;
      const p = (Presets?.PLATFORMS || []).find(x => x.id === id);
      if (!p) return;
      if (p.maxMB > 0) this.els.target.value = p.maxMB;
      else this.els.target.value = '';
      if (p.maxSide > 0) this.els.maxside.value = p.maxSide;
      else this.els.maxside.value = '';
      this.updateSummary();
    },

    async loadFile(file) {
      this.file = file;
      this.els.runBtn.disabled = true;
      this.els.output.style.display = 'none';
      this.els.info.style.display = 'block';
      this.els.info.textContent = 'Decoding GIF...';
      try {
        const decoded = await Engine.decodeGif(file);
        this.decoded = decoded;
        const dur = decoded.frames.reduce((a, f) => a + (f.delayCS || 4), 0) / 100;
        this.els.info.innerHTML = `<div class="file-name">${file.name}</div>
          <div class="meta-row">
            <div class="meta-pill">Original: <b>${Bitrate.formatBytes(file.size)}</b></div>
            <div class="meta-pill">Resolution: <b>${decoded.width}×${decoded.height}</b></div>
            <div class="meta-pill">Frames: <b>${decoded.frames.length}</b></div>
            <div class="meta-pill">Duration: <b>${dur.toFixed(2)}s</b></div>
          </div>`;
        this.els.runBtn.disabled = false;
        this.updateSummary();
      } catch (err) {
        this.els.info.textContent = '❌ ' + err.message;
      }
    },

    updateSummary() {
      if (!this.file || !this.decoded) return;
      const target = parseFloat(this.els.target.value) || 0;
      const maxSide = parseInt(this.els.maxside.value, 10) || 0;
      const colors = parseInt(this.els.colors.value, 10) || 255;
      const dur = this.decoded.frames.reduce((a, f) => a + (f.delayCS || 4), 0) / 100;
      this.els.summary.innerHTML =
        `Original: <b>${Bitrate.formatBytes(this.file.size)}</b> · ` +
        `Target: <b>${target ? target + ' MB' : 'Smart compress'}</b> · ` +
        `Max side: <b>${maxSide || 'Original'}</b> · Palette: <b>${colors} colors</b> · Dither: <b>${this.els.dither.value}</b><br>` +
        `Temporal tile delta + transparent skip + lossy LZW will be applied.`;
    },

    async run() {
      if (!this.file || this.processing) return;
      this.processing = true;
      this.els.runBtn.disabled = true;
      this.els.output.style.display = 'none';
      this.els.progress.style.display = 'block';
      this.els.fill.style.width = '1%';
      this.els.status.textContent = 'Compressing GIF...';

      try {
        const res = await Engine.compressGif(this.file, {
          targetSizeMB: parseFloat(this.els.target.value) || 0,
          maxSide: parseInt(this.els.maxside.value, 10) || 0,
          maxColors: parseInt(this.els.colors.value, 10) || 255,
          ditherMode: this.els.dither.value || 'anchored_hybrid',
          ditherStrength: 0.85,
          loop: 0,
          filename: (this.file.name || 'gif').replace(/\.[^.]+$/, '') + '_compressed.gif'
        }, ({ percent, message }) => {
          this.els.fill.style.width = Math.min(100, percent || 0).toFixed(1) + '%';
          if (message) this.els.status.textContent = message;
        });

        this.result = res;
        this._url = URL.createObjectURL(res.blob);
        this.els.result.src = this._url;
        const savedPct = Math.max(0, (1 - res.size / Math.max(1, this.file.size)) * 100);
        this.els.compare.innerHTML =
          `Original: <b>${Bitrate.formatBytes(this.file.size)}</b> → Compressed: <b>${Bitrate.formatBytes(res.size)}</b> ` +
          `(<b style="color:#7ff0c2">-${savedPct.toFixed(1)}%</b>)<br>` +
          `New resolution: <b>${res.width}×${res.height}</b> · Frames: <b>${res.frameCount}</b> · Loop ∞`;
        this.els.output.style.display = 'block';
        this.els.fill.style.width = '100%';
        this.els.status.textContent = '✅ Compressed: ' + Bitrate.formatBytes(res.size);
      } catch (err) {
        console.error(err);
        this.els.status.textContent = '❌ ' + (err.message || 'Compress failed');
      } finally {
        this.processing = false;
        this.els.runBtn.disabled = false;
      }
    },

    saveLibrary() {
      if (!this.result) return;
      const doSave = async (fid) => {
        await root.GifsLabIDB.savePreview(fid, this.result.filename, this.result.blob, {
          duration: this.result.duration, width: this.result.width, height: this.result.height, format: 'gif', loop: 0
        });
        if (window.App?.toast) App.toast('Saved compressed GIF to Library', 'success');
      };
      if (window.App?.openFolderModal) window.App.openFolderModal('save', doSave);
      else root.GifsLabIDB.createFolder('Compressed GIFs').then(doSave);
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
        const file = new File([this.result.blob], this.result.filename, { type: 'image/gif' });
        if (navigator.canShare && navigator.canShare({ files: [file] })) {
          navigator.share({ files: [file], title: this.result.filename }).catch(() => {});
        } else if (window.App?.toast) App.toast('Share not supported here.', 'error');
      } catch (e) {}
    }
  };

  root.GifsLabCompressUI = CompressUI;
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => CompressUI.init());
  else setTimeout(() => CompressUI.init(), 0);
})(window);
