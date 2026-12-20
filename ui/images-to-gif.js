(function (root) {
  const $ = id => document.getElementById(id);
  const Engine = root.GifsLabEngine;
  const Bitrate = root.GifsLabBitrate;

  const ImagesToGifUI = {
    mode: 'images', // 'images' | 'gif'
    imageFiles: [],
    gifFile: null,
    decodedGif: null,
    processing: false,
    els: {},

    ensureScreen() {
      let screen = $('screen-images-to-gif');
      if (!screen) {
        screen = document.createElement('div');
        screen.id = 'screen-images-to-gif';
        screen.className = 'screen';
        document.body.appendChild(screen);
      }
      if (screen.dataset.ready) return screen;
      screen.innerHTML = `
        <div class="topbar">
          <button class="back-btn" data-itg-back>← Back</button>
          <div class="topbar-brand"><img src="favicon.png" alt="GifsLab"><span>GifsLab</span></div>
        </div>
        <h2 class="screen-title">Images ↔ GIF Studio</h2>
        <section class="card">
          <div style="display:flex;gap:6px;margin-bottom:10px">
            <button class="mini-btn" data-itg-tab="images" style="padding:8px 12px">Images → GIF</button>
            <button class="mini-btn" data-itg-tab="gif" style="padding:8px 12px">GIF → Images</button>
          </div>

          <div data-itg-images-pane>
            <label class="upload-zone">
              <input type="file" data-itg-images-input accept="image/*" multiple>
              <div class="upload-icon">🖼️</div>
              <div class="upload-label">Tap to Select Multiple Images</div>
              <div class="upload-sub">Sequence frames → Loop GIF</div>
            </label>
            <div data-itg-images-list style="margin-top:8px"></div>
            <div class="grid-2" style="margin-top:8px">
              <div class="field"><label>Frame Delay (ms)</label><input type="number" data-itg-delay value="120" min="20" step="10"></div>
              <div class="field"><label>Target Size (MB, optional)</label><input type="number" data-itg-target min="0" step="0.1" placeholder="Auto"></div>
            </div>
            <button class="btn btn-primary" data-itg-create-gif disabled>⚡ Create Loop GIF</button>
            <div class="progress-wrap" data-itg-progress style="display:none">
              <div class="progress-bar-bg"><div class="progress-fill" data-itg-fill"></div></div>
              <div class="status-text" data-itg-status>Ready</div>
            </div>
            <div data-itg-gif-output style="display:none;margin-top:10px;text-align:center;background:#0a0f18;border-radius:10px;padding:8px">
              <img data-itg-gif-result style="max-width:100%;max-height:260px;border-radius:8px">
              <div class="btn-row" style="margin-top:8px">
                <button class="btn btn-primary" data-itg-save-lib>💾 Save Library</button>
                <button class="btn btn-secondary" data-itg-save-gallery>📱 Gallery</button>
                <button class="btn btn-secondary" data-itg-download>⬇ Download</button>
              </div>
            </div>
          </div>

          <div data-itg-gif-pane style="display:none">
            <label class="upload-zone">
              <input type="file" data-itg-gif-input accept="image/gif">
              <div class="upload-icon">🎞️</div>
              <div class="upload-label">Tap to Select GIF</div>
              <div class="upload-sub">Extract all frames as PNG/JPEG images</div>
            </label>
            <div data-itg-gif-info class="file-info" style="display:none;margin-top:8px"></div>
            <div class="field" style="margin-top:8px">
              <label>Output Image Format</label>
              <select data-itg-format>
                <option value="image/png">PNG (Lossless)</option>
                <option value="image/jpeg">JPEG (Smaller)</option>
              </select>
            </div>
            <button class="btn btn-primary" data-itg-extract disabled>🖼️ Extract Frames</button>
            <div class="progress-wrap" data-itg-extract-progress style="display:none">
              <div class="progress-bar-bg"><div class="progress-fill" data-itg-extract-fill"></div></div>
              <div class="status-text" data-itg-extract-status>Ready</div>
            </div>
            <div data-itg-frames-preview style="margin-top:10px;display:flex;flex-wrap:wrap;gap:6px"></div>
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
        tabImages: screen.querySelector('[data-itg-tab="images"]'),
        tabGif: screen.querySelector('[data-itg-tab="gif"]'),
        imagesPane: screen.querySelector('[data-itg-images-pane]'),
        gifPane: screen.querySelector('[data-itg-gif-pane]'),
        imagesInput: screen.querySelector('[data-itg-images-input]'),
        imagesList: screen.querySelector('[data-itg-images-list]'),
        delay: screen.querySelector('[data-itg-delay]'),
        target: screen.querySelector('[data-itg-target]'),
        createGifBtn: screen.querySelector('[data-itg-create-gif]'),
        progress: screen.querySelector('[data-itg-progress]'),
        fill: screen.querySelector('[data-itg-fill]'),
        status: screen.querySelector('[data-itg-status]'),
        gifOutput: screen.querySelector('[data-itg-gif-output]'),
        gifResult: screen.querySelector('[data-itg-gif-result]'),
        gifInput: screen.querySelector('[data-itg-gif-input]'),
        gifInfo: screen.querySelector('[data-itg-gif-info]'),
        format: screen.querySelector('[data-itg-format]'),
        extractBtn: screen.querySelector('[data-itg-extract]'),
        extractProgress: screen.querySelector('[data-itg-extract-progress]'),
        extractFill: screen.querySelector('[data-itg-extract-fill]'),
        extractStatus: screen.querySelector('[data-itg-extract-status]'),
        framesPreview: screen.querySelector('[data-itg-frames-preview]')
      };

      screen.querySelector('[data-itg-back]')?.addEventListener('click', () => {
        if (window.App?.internalBack) App.internalBack();
      });
      this.els.tabImages?.addEventListener('click', () => this.open('images'));
      this.els.tabGif?.addEventListener('click', () => this.open('gif'));

      this.els.imagesInput?.addEventListener('change', e => {
        const files = Array.from(e.target.files || []);
        e.target.value = '';
        if (files.length) {
          this.imageFiles.push(...files);
          this.renderImagesList();
        }
      });
      this.els.createGifBtn?.addEventListener('click', () => this.createGif());

      this.els.gifInput?.addEventListener('change', async e => {
        const f = e.target.files?.[0]; e.target.value = '';
        if (f) await this.loadGifForExtract(f);
      });
      this.els.extractBtn?.addEventListener('click', () => this.extractFrames());

      screen.querySelector('[data-itg-save-lib]')?.addEventListener('click', () => this.saveLibrary());
      screen.querySelector('[data-itg-save-gallery]')?.addEventListener('click', () => this.saveGallery());
      screen.querySelector('[data-itg-download]')?.addEventListener('click', () => this.download());
      return this;
    },

    open(mode = 'images') {
      this.ensureScreen();
      this.mode = mode;
      this.els.imagesPane.style.display = mode === 'images' ? 'block' : 'none';
      this.els.gifPane.style.display = mode === 'gif' ? 'block' : 'none';
      this.els.tabImages.style.background = mode === 'images' ? '#132a3e' : '#182233';
      this.els.tabGif.style.background = mode === 'gif' ? '#132a3e' : '#182233';
      return this;
    },

    renderImagesList() {
      const list = this.els.imagesList;
      if (!this.imageFiles.length) {
        list.innerHTML = '';
        this.els.createGifBtn.disabled = true;
        return;
      }
      this.els.createGifBtn.disabled = false;
      list.innerHTML = this.imageFiles.map((f, i) => `
        <div style="display:flex;align-items:center;gap:8px;padding:5px 8px;background:#0d1320;border:1px solid #24314a;border-radius:7px;margin-bottom:4px;font-size:12px">
          <span>#${i + 1}</span>
          <span style="flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${f.name}</span>
          <span style="color:#8b9bb4">${Bitrate.formatBytes(f.size)}</span>
          <button type="button" class="mini-btn" data-img-up="${i}" style="padding:2px 5px">↑</button>
          <button type="button" class="mini-btn" data-img-down="${i}" style="padding:2px 5px">↓</button>
          <button type="button" class="mini-btn del" data-img-del="${i}" style="padding:2px 5px">✕</button>
        </div>
      `).join('');

      list.querySelectorAll('[data-img-up]').forEach(b => b.addEventListener('click', () => {
        const i = Number(b.dataset.imgUp);
        if (i <= 0) return;
        [this.imageFiles[i - 1], this.imageFiles[i]] = [this.imageFiles[i], this.imageFiles[i - 1]];
        this.renderImagesList();
      }));
      list.querySelectorAll('[data-img-down]').forEach(b => b.addEventListener('click', () => {
        const i = Number(b.dataset.imgDown);
        if (i >= this.imageFiles.length - 1) return;
        [this.imageFiles[i + 1], this.imageFiles[i]] = [this.imageFiles[i], this.imageFiles[i + 1]];
        this.renderImagesList();
      }));
      list.querySelectorAll('[data-img-del]').forEach(b => b.addEventListener('click', () => {
        this.imageFiles.splice(Number(b.dataset.imgDel), 1);
        this.renderImagesList();
      }));
    },

    async createGif() {
      if (!this.imageFiles.length || this.processing) return;
      this.processing = true;
      this.els.createGifBtn.disabled = true;
      this.els.gifOutput.style.display = 'none';
      this.els.progress.style.display = 'block';
      this.els.fill.style.width = '1%';
      this.els.status.textContent = 'Building GIF from images...';

      try {
        const delayMs = Math.max(20, parseFloat(this.els.delay.value) || 120);
        const delayCS = Math.max(2, Math.round(delayMs / 10));
        const res = await Engine.imagesToGif(this.imageFiles, {
          delayCS,
          targetSizeMB: parseFloat(this.els.target.value) || 0,
          loop: 0,
          filename: 'images_gifslab.gif'
        }, ({ percent, message }) => {
          this.els.fill.style.width = Math.min(100, percent || 0).toFixed(1) + '%';
          if (message) this.els.status.textContent = message;
        });

        this.result = res;
        this._url = URL.createObjectURL(res.blob);
        this.els.gifResult.src = this._url;
        this.els.gifOutput.style.display = 'block';
        this.els.fill.style.width = '100%';
        this.els.status.textContent = '✅ GIF created: ' + Bitrate.formatBytes(res.size);
      } catch (err) {
        console.error(err);
        this.els.status.textContent = '❌ ' + (err.message || 'Create failed');
      } finally {
        this.processing = false;
        this.els.createGifBtn.disabled = false;
      }
    },

    async loadGifForExtract(file) {
      this.gifFile = file;
      this.els.extractBtn.disabled = true;
      this.els.gifInfo.style.display = 'block';
      this.els.gifInfo.textContent = 'Decoding GIF...';
      try {
        const decoded = await Engine.decodeGif(file);
        this.decodedGif = decoded;
        const dur = decoded.frames.reduce((a, f) => a + (f.delayCS || 4), 0) / 100;
        this.els.gifInfo.innerHTML = `<div class="file-name">${file.name}</div>
          <div class="meta-row">
            <div class="meta-pill">Frames: <b>${decoded.frames.length}</b></div>
            <div class="meta-pill">Resolution: <b>${decoded.width}×${decoded.height}</b></div>
            <div class="meta-pill">Size: <b>${Bitrate.formatBytes(file.size)}</b></div>
            <div class="meta-pill">Duration: <b>${dur.toFixed(2)}s</b></div>
          </div>`;
        this.els.extractBtn.disabled = false;
      } catch (err) {
        this.els.gifInfo.textContent = '❌ ' + err.message;
      }
    },

    async extractFrames() {
      if (!this.gifFile || this.processing) return;
      this.processing = true;
      this.els.extractBtn.disabled = true;
      this.els.framesPreview.innerHTML = '';
      this.els.extractProgress.style.display = 'block';
      this.els.extractFill.style.width = '1%';
      this.els.extractStatus.textContent = 'Extracting frames...';

      try {
        const mime = this.els.format.value || 'image/png';
        const res = await Engine.gifToImages(this.gifFile, { mime });
        this.extractedImages = res.images;
        this.els.framesPreview.innerHTML = '';
        for (let i = 0; i < res.images.length; i++) {
          const imgInfo = res.images[i];
          const url = URL.createObjectURL(imgInfo.blob);
          const div = document.createElement('div');
          div.style.cssText = 'display:flex;flex-direction:column;align-items:center;gap:4px;padding:4px;background:#0d1320;border:1px solid #24314a;border-radius:6px';
          div.innerHTML = `
            <img src="${url}" style="width:64px;height:64px;object-fit:contain;border-radius:4px">
            <span style="font-size:10px;color:#8b9bb4">Frame ${i + 1}</span>
            <button type="button" class="mini-btn" data-dl-frame="${i}" style="padding:3px 6px;font-size:10px">⬇</button>
          `;
          div.querySelector('[data-dl-frame]').addEventListener('click', () => {
            const a = document.createElement('a');
            a.href = url; a.download = `gifslab_frame_${i + 1}.${mime === 'image/jpeg' ? 'jpg' : 'png'}`;
            document.body.appendChild(a); a.click(); setTimeout(() => a.remove(), 1000);
          });
          this.els.framesPreview.appendChild(div);
          this.els.extractFill.style.width = ((i + 1) / res.images.length * 100).toFixed(1) + '%';
          this.els.extractStatus.textContent = `Extracted ${i + 1}/${res.images.length}`;
        }
        this.els.extractStatus.textContent = `✅ Extracted ${res.images.length} frames`;
      } catch (err) {
        console.error(err);
        this.els.extractStatus.textContent = '❌ ' + (err.message || 'Extract failed');
      } finally {
        this.processing = false;
        this.els.extractBtn.disabled = false;
      }
    },

    saveLibrary() {
      if (!this.result) return;
      const doSave = async (fid) => {
        await root.GifsLabIDB.savePreview(fid, this.result.filename, this.result.blob, {
          duration: this.result.duration, width: this.result.width, height: this.result.height, format: 'gif', loop: 0
        });
        if (window.App?.toast) App.toast('Saved to Library', 'success');
      };
      if (window.App?.openFolderModal) window.App.openFolderModal('save', doSave);
      else root.GifsLabIDB.createFolder('Images GIFs').then(doSave);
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
    }
  };

  root.GifsLabImagesToGifUI = ImagesToGifUI;
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => ImagesToGifUI.init());
  else setTimeout(() => ImagesToGifUI.init(), 0);
})(window);
