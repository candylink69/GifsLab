(function (root) {
  const $ = id => document.getElementById(id);
  const qsa = (sel, el = document) => Array.from(el.querySelectorAll(sel));

  const App = {
    screens: ['home', 'workspace', 'library', 'camera', 'gif-to-video', 'compress', 'images-to-gif'],
    screenAliases: {
      single: 'workspace',
      multi: 'workspace',
      'video-to-gif': 'workspace',
      'gif-editor': 'workspace',
      'gif-to-video': 'gif-to-video',
      compress: 'compress',
      'images-to-gif': 'images-to-gif'
    },
    currentScreen: 'home',
    defaultFolderId: null,
    wakeLock: null,
    folderModalState: { mode: null, callback: null },
    swRegistration: null,

    fmtSize(b) {
      if (root.GifsLabBitrate) return root.GifsLabBitrate.formatBytes(b);
      if (b == null || isNaN(b)) return '—';
      return b >= 1048576 ? (b / 1048576).toFixed(2) + ' MB' : (b / 1024).toFixed(0) + ' KB';
    },

    escapeHtml(s) {
      return String(s || '').replace(/[&<>"']/g, c => ({
        '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
      }[c]));
    },

    safeBaseName(n) {
      return String(n || 'gifslab').replace(/\.[^.]+$/, '').replace(/[^a-zA-Z0-9_-]+/g, '_').slice(0, 48) || 'gifslab';
    },

    toast(msg, type = 'info') {
      const cont = $('toastContainer');
      if (!cont) return;
      const el = document.createElement('div');
      el.className = 'toast ' + (type || 'info');
      el.textContent = msg;
      cont.appendChild(el);
      setTimeout(() => {
        el.classList.add('hide');
        setTimeout(() => el.remove(), 350);
      }, 3800);
    },

    async requestWakeLock() {
      try {
        if (navigator.wakeLock && navigator.wakeLock.request) {
          this.wakeLock = await navigator.wakeLock.request('screen');
        }
      } catch (e) {}
    },

    releaseWakeLock() {
      try { if (this.wakeLock) this.wakeLock.release(); } catch (e) {}
      this.wakeLock = null;
    },

    async fallbackDownload(blob, filename) {
      const dataUrl = await new Promise((res, rej) => {
        const fr = new FileReader();
        fr.onload = () => res(fr.result);
        fr.onerror = () => rej(fr.error || new Error('Read failed'));
        fr.readAsDataURL(blob);
      });
      const a = document.createElement('a');
      a.href = dataUrl;
      a.download = filename || 'gifslab.gif';
      a.style.display = 'none';
      document.body.appendChild(a);
      a.click();
      setTimeout(() => { try { a.remove(); } catch (e) {} }, 15000);
    },

    async downloadBlob(blob, filename, customFolder = '') {
      if (!blob) return false;
      const bridge = root.GifsLabDownload || root.PreviewerDownload;
      if (bridge && typeof bridge.exportBlob === 'function') {
        const res = await bridge.exportBlob(blob, filename, customFolder);
        if (res && res.method && res.method !== 'failed') {
          if (res.method === 'php' || res.method === 'android-bridge') {
            this.toast('Saved to Gallery: ' + (res.path || filename), 'success');
          } else {
            this.toast('Download triggered. Check Downloads/Gallery.', 'info');
          }
          return true;
        }
      }

      try {
        if (root.GifsLabPhpBridge && root.GifsLabPhpBridge.saveToGallery) {
          const res = await root.GifsLabPhpBridge.saveToGallery(blob, filename, customFolder);
          if (res && res.ok) {
            this.toast('Saved to Gallery: ' + (res.path || filename), 'success');
            return true;
          }
        }
      } catch (err) {
        console.warn('PHP save failed:', err);
      }

      try {
        await this.fallbackDownload(blob, filename);
        this.toast('Download triggered (fallback). Check Downloads.', 'info');
        return true;
      } catch (e2) {
        this.toast('Download failed: ' + (e2.message || 'Unknown'), 'error');
        return false;
      }
    },

    tryShare(blob, filename) {
      try {
        if (!navigator.share) return false;
        const file = new File([blob], filename || 'gifslab.gif', { type: blob.type || 'image/gif' });
        if (navigator.canShare && !navigator.canShare({ files: [file] })) return false;
        const p = navigator.share({ files: [file], title: filename || 'GifsLab GIF' });
        if (p && p.catch) p.catch(() => {});
        return true;
      } catch (e) {
        return false;
      }
    },

    // ---------- Navigation + History ----------
    normalizeScreen(name) {
      if (!name) return 'home';
      const mapped = this.screenAliases[name] || name;
      return this.screens.includes(mapped) ? mapped : 'home';
    },

    applyScreen(name) {
      const target = this.normalizeScreen(name);
      this.currentScreen = target;
      this.screens.forEach(s => {
        const el = $('screen-' + s);
        if (el) el.classList.toggle('active', s === target);
      });
      if (target === 'home' && root.GifsLabHomeUI) {
        root.GifsLabHomeUI.refresh?.();
      }
      if (target === 'library' && root.GifsLabLibraryUI) {
        root.GifsLabLibraryUI.load?.();
      }
      if (target === 'camera' && root.GifsLabCameraUI) {
        root.GifsLabCameraUI.open?.();
      }
      window.scrollTo(0, 0);
    },

    applyState(st) {
      st = st || { screen: 'home' };
      if (st.screen === 'library' && st.folderId != null && root.GifsLabLibraryUI) {
        root.GifsLabLibraryUI.openFolder?.(st.folderId);
      }
      this.applyScreen(st.screen || 'home');
    },

    navigateTo(name, extra) {
      const target = this.normalizeScreen(name);
      const state = Object.assign({ screen: target }, extra || {});
      try { history.pushState(state, ''); } catch (e) {}
      this.applyState(state);
    },

    internalBack() {
      if (history.state && history.state.screen && history.state.screen !== 'home') {
        history.back();
        return;
      }
      if (this.currentScreen !== 'home') {
        this.navigateTo('home');
        return;
      }
    },

    // ---------- Custom Folder Modal ----------
    openFolderModal(mode, callback) {
      this.folderModalState = { mode: mode || 'save', callback: callback || null };
      const title = $('folderModalTitle');
      const createBtn = $('folderModalCreate');
      const input = $('newFolderInput');
      const listEl = $('folderModalList');
      const divider = $('folderModalDivider');

      if (title) title.textContent = mode === 'create' ? 'Create Custom Folder' : 'Save to Library Folder';
      if (createBtn) createBtn.textContent = mode === 'create' ? 'Create Folder' : 'Create & Save';
      if (input) input.value = '';

      if (listEl && divider) {
        listEl.style.display = mode === 'create' ? 'none' : 'flex';
        divider.style.display = mode === 'create' ? 'none' : 'block';
      }

      this.renderFolderModalList();
      const modal = $('folderModal');
      if (modal) modal.classList.remove('hidden');
    },

    closeFolderModal() {
      const modal = $('folderModal');
      if (modal) modal.classList.add('hidden');
      this.folderModalState = { mode: null, callback: null };
    },

    async renderFolderModalList() {
      const listEl = $('folderModalList');
      if (!listEl) return;
      try {
        const db = root.GifsLabIDB || root.EngineDB;
        if (!db) {
          listEl.innerHTML = '<div class="empty-text">Storage not ready.</div>';
          return;
        }
        const folders = await db.getFolders();
        if (!folders || !folders.length) {
          listEl.innerHTML = '<div class="empty-text">No folders yet. Create a custom folder below.</div>';
          return;
        }
        listEl.innerHTML = folders.map(f =>
          `<button type="button" class="folder-option" data-folder-id="${f.id}">📁 ${this.escapeHtml(f.name)}</button>`
        ).join('');

        listEl.querySelectorAll('[data-folder-id]').forEach(btn => {
          btn.addEventListener('click', async () => {
            const fid = Number(btn.dataset.folderId);
            const cb = this.folderModalState.callback;
            const mode = this.folderModalState.mode;
            this.closeFolderModal();
            if (mode === 'save' && cb) {
              try { await cb(fid); }
              catch (e) { this.toast('Save failed: ' + e.message, 'error'); }
            }
          });
        });
      } catch (e) {
        listEl.innerHTML = '<div class="empty-text">Error loading folders.</div>';
      }
    },

    async createFolderFromModal() {
      const input = $('newFolderInput');
      const name = (input && input.value || '').trim();
      if (!name) {
        this.toast('Enter a custom folder name', 'error');
        return;
      }
      try {
        const db = root.GifsLabIDB || root.EngineDB;
        const id = await db.createFolder(name);
        const mode = this.folderModalState.mode;
        const cb = this.folderModalState.callback;
        this.closeFolderModal();
        if (mode === 'save') {
          if (cb) await cb(id);
        } else {
          this.toast('Folder created: ' + name, 'success');
          if (this.currentScreen === 'library' && root.GifsLabLibraryUI) {
            root.GifsLabLibraryUI.load();
          }
        }
      } catch (e) {
        this.toast('Folder error: ' + e.message, 'error');
      }
    },

    // ---------- PWA Service Worker ----------
    registerServiceWorker() {
      if (!('serviceWorker' in navigator)) return;
      const protocol = location.protocol;
      if (protocol !== 'https:' && location.hostname !== 'localhost' && location.hostname !== '127.0.0.1') {
        return;
      }
      navigator.serviceWorker.register('sw.js').then(reg => {
        this.swRegistration = reg;
      }).catch(() => {});
    },

    async init() {
      try { history.replaceState({ screen: 'home' }, ''); } catch (e) {}

      window.addEventListener('popstate', (e) => {
        this.applyState(e.state || { screen: 'home' });
      });

      // Bind generic data-nav buttons (if any)
      qsa('[data-nav]').forEach(btn => {
        if (btn._appNavBound) return;
        btn._appNavBound = true;
        btn.addEventListener('click', () => {
          const target = btn.dataset.nav;
          if (target === 'library') this.navigateTo('library');
          else if (target === 'workspace' || target === 'single' || target === 'multi') {
            // Input files are triggered by home.js / module handlers
          } else {
            this.navigateTo(target);
          }
        });
      });

      qsa('[data-back="home"]').forEach(btn => {
        if (btn._appBackBound) return;
        btn._appBackBound = true;
        btn.addEventListener('click', () => this.internalBack());
      });

      const fCancel = $('folderModalCancel');
      const fCreate = $('folderModalCreate');
      if (fCancel) fCancel.addEventListener('click', () => this.closeFolderModal());
      if (fCreate) fCreate.addEventListener('click', () => this.createFolderFromModal());

      // Initialise UI modules
      if (root.GifsLabHomeUI) root.GifsLabHomeUI.init?.();
      if (root.GifsLabLibraryUI) root.GifsLabLibraryUI.init?.();
      if (root.GifsLabCameraUI) root.GifsLabCameraUI.init?.();
      if (root.GifsLabGifToVideoUI) root.GifsLabGifToVideoUI.init?.();
      if (root.GifsLabCompressUI) root.GifsLabCompressUI.init?.();
      if (root.GifsLabImagesToGifUI) root.GifsLabImagesToGifUI.init?.();
      if (root.GifsLabWorkspace) root.GifsLabWorkspace.init?.();

      // Init storage
      try {
        const db = root.GifsLabIDB || root.EngineDB;
        if (db && typeof db.init === 'function') {
          this.defaultFolderId = await db.init();
        }
      } catch (e) {
        console.error(e);
        this.toast('Storage init error: ' + e.message, 'error');
      }

      // Check PHP bridge server
      if (root.GifsLabPhpBridge && root.GifsLabPhpBridge.checkServer) {
        root.GifsLabPhpBridge.checkServer().then(res => {
          if (!res || !res.ok) console.warn('[GifsLab] PHP bridge not ready:', res);
        }).catch(() => {});
      }

      this.registerServiceWorker();
      this.applyScreen('home');
    }
  };

  root.App = App;

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => App.init());
  } else {
    App.init();
  }
})(window);
