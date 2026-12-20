(function (root) {
  const $ = id => document.getElementById(id);
  const IDB = () => root.GifsLabIDB || root.EngineDB;
  const Bitrate = root.GifsLabBitrate;
  const Time = root.GifsLabTime;

  const LibraryUI = {
    folders: [],
    previews: [],
    currentFolderId: null,
    searchQuery: '',
    batchMode: false,
    selectedIds: new Set(),
    els: {},

    ensureScreen() {
      let screen = $('screen-library');
      if (!screen) {
        screen = document.createElement('div');
        screen.id = 'screen-library';
        screen.className = 'screen';
        document.body.appendChild(screen);
      }
      if (screen.dataset.ready) return screen;
      screen.innerHTML = `
        <div class="topbar">
          <button class="back-btn" data-lib-back>← Back</button>
          <div class="topbar-brand">
            <img src="favicon.png" alt="GifsLab" onerror="this.style.display='none';this.nextElementSibling.style.display='inline'">
            <span>GifsLab</span>
          </div>
        </div>
        <h2 class="screen-title">Library (Custom Folders & Saved GIFs)</h2>
        <section class="card">
          <div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;justify-content:space-between;margin-bottom:10px">
            <div style="font-size:13px;font-weight:700;color:#dbeafe" data-lib-crumb>All Folders</div>
            <div style="display:flex;gap:6px;flex-wrap:wrap">
              <input type="text" data-lib-search placeholder="Search..." style="padding:7px 10px;border-radius:8px;border:1px solid #2b3952;background:#0d1320;color:#fff;font-size:12px;width:120px">
              <button class="mini-btn" data-lib-batch-toggle style="padding:7px 10px">Batch</button>
              <button class="mini-btn" data-lib-backup style="padding:7px 10px">Backup</button>
              <button class="mini-btn" data-lib-restore style="padding:7px 10px">Restore</button>
              <button class="mini-btn" data-lib-new-folder style="padding:7px 10px;background:#132a3e;color:#7dd3fc">＋ New Folder</button>
            </div>
          </div>
          <div data-lib-folders-view>
            <div data-lib-folders-list><div class="empty-text">Loading folders...</div></div>
          </div>
          <div data-lib-previews-view class="hidden">
            <div style="display:flex;gap:6px;margin-bottom:8px;align-items:center">
              <button class="mini-btn" data-lib-back-folders>← Folders</button>
              <button class="mini-btn" data-lib-rename-folder style="display:none">Rename Folder</button>
            </div>
            <div data-lib-previews-list><div class="empty-text">No previews in this folder.</div></div>
          </div>
          <div data-lib-batch-bar style="display:none;margin-top:10px;gap:6px;flex-wrap:wrap">
            <button class="mini-btn open" data-lib-batch-export>Export Selected</button>
            <button class="mini-btn del" data-lib-batch-delete>Delete Selected</button>
            <span data-lib-batch-count style="font-size:12px;color:#8b9bb4">0 selected</span>
          </div>
        </section>
        <input type="file" data-lib-restore-input accept="application/json" style="display:none">
      `;
      screen.dataset.ready = '1';
      return screen;
    },

    init() {
      const screen = this.ensureScreen();
      this.els = {
        screen,
        crumb: screen.querySelector('[data-lib-crumb]'),
        search: screen.querySelector('[data-lib-search]'),
        batchToggle: screen.querySelector('[data-lib-batch-toggle]'),
        backupBtn: screen.querySelector('[data-lib-backup]'),
        restoreBtn: screen.querySelector('[data-lib-restore]'),
        restoreInput: screen.querySelector('[data-lib-restore-input]'),
        newFolderBtn: screen.querySelector('[data-lib-new-folder]'),
        foldersView: screen.querySelector('[data-lib-folders-view]'),
        foldersList: screen.querySelector('[data-lib-folders-list]'),
        previewsView: screen.querySelector('[data-lib-previews-view]'),
        previewsList: screen.querySelector('[data-lib-previews-list]'),
        backFoldersBtn: screen.querySelector('[data-lib-back-folders]'),
        renameFolderBtn: screen.querySelector('[data-lib-rename-folder]'),
        batchBar: screen.querySelector('[data-lib-batch-bar]'),
        batchCount: screen.querySelector('[data-lib-batch-count]'),
        batchExport: screen.querySelector('[data-lib-batch-export]'),
        batchDelete: screen.querySelector('[data-lib-batch-delete]')
      };

      screen.querySelector('[data-lib-back]')?.addEventListener('click', () => {
        if (this.currentFolderId != null) this.openFolders();
        else if (window.App?.internalBack) App.internalBack();
      });

      this.els.search?.addEventListener('input', () => {
        this.searchQuery = this.els.search.value.trim().toLowerCase();
        this.renderCurrent();
      });

      this.els.newFolderBtn?.addEventListener('click', async () => {
        const name = prompt('Enter custom folder name:', 'New Folder');
        if (!name || !name.trim()) return;
        await IDB().createFolder(name.trim());
        if (window.App?.toast) App.toast('Folder created: ' + name.trim(), 'success');
        await this.load();
      });

      this.els.backFoldersBtn?.addEventListener('click', () => this.openFolders());
      this.els.renameFolderBtn?.addEventListener('click', async () => {
        if (this.currentFolderId == null) return;
        const f = this.folders.find(x => x.id === this.currentFolderId);
        if (!f) return;
        const newName = prompt('Rename folder:', f.name);
        if (!newName || !newName.trim()) return;
        await this._renameFolder(this.currentFolderId, newName.trim());
        await this.load();
      });

      this.els.batchToggle?.addEventListener('click', () => {
        this.batchMode = !this.batchMode;
        this.selectedIds.clear();
        this.els.batchBar.style.display = this.batchMode ? 'flex' : 'none';
        this.renderCurrent();
      });
      this.els.batchDelete?.addEventListener('click', async () => {
        if (!this.selectedIds.size) return;
        if (!confirm(`Delete ${this.selectedIds.size} previews?`)) return;
        for (const id of Array.from(this.selectedIds)) await IDB().deletePreview(id);
        this.selectedIds.clear();
        this.updateBatchCount();
        await this.load();
      });
      this.els.batchExport?.addEventListener('click', async () => {
        if (!this.selectedIds.size) return;
        for (const id of Array.from(this.selectedIds)) {
          const p = await IDB().getPreview(id);
          if (!p) continue;
          if (root.GifsLabPhpBridge?.saveToGallery) {
            const res = await root.GifsLabPhpBridge.saveToGallery(p.blob, p.name);
            if (res?.ok) continue;
          }
          const url = URL.createObjectURL(p.blob);
          const a = document.createElement('a');
          a.href = url; a.download = p.name || 'gifslab.gif';
          document.body.appendChild(a); a.click(); setTimeout(() => { a.remove(); URL.revokeObjectURL(url); }, 1000);
        }
        if (window.App?.toast) App.toast('Exported selected previews.', 'success');
      });

      this.els.backupBtn?.addEventListener('click', () => this.exportBackup());
      this.els.restoreBtn?.addEventListener('click', () => this.els.restoreInput?.click());
      this.els.restoreInput?.addEventListener('change', async (e) => {
        const f = e.target.files?.[0]; e.target.value = '';
        if (!f) return;
        try {
          const text = await f.text();
          const data = JSON.parse(text);
          await this.importBackup(data);
          if (window.App?.toast) App.toast('Backup restored.', 'success');
          await this.load();
        } catch (err) {
          if (window.App?.toast) App.toast('Restore failed: ' + err.message, 'error');
        }
      });
      return this;
    },

    async _renameFolder(id, newName) {
      const db = await IDB().open();
      return new Promise((resolve, reject) => {
        const tx = db.transaction('folders', 'readwrite');
        const req = tx.objectStore('folders').get(id);
        req.onsuccess = () => {
          const rec = req.result;
          if (!rec) return resolve(false);
          rec.name = newName;
          tx.objectStore('folders').put(rec);
        };
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => reject(tx.error);
      });
    },

    async load() {
      try {
        this.folders = await IDB().getFolders();
        this.previews = await IDB().getAllPreviews();
        this.renderCurrent();
      } catch (e) {
        console.error(e);
        if (window.App?.toast) App.toast('Library load error: ' + e.message, 'error');
      }
    },

    openFolders() {
      this.currentFolderId = null;
      this.renderCurrent();
    },

    openFolder(id) {
      this.currentFolderId = id;
      this.renderCurrent();
    },

    renderCurrent() {
      if (this.currentFolderId == null) {
        this.els.foldersView.classList.remove('hidden');
        this.els.previewsView.classList.add('hidden');
        this.els.renameFolderBtn.style.display = 'none';
        this.els.crumb.textContent = 'All Folders';
        this.renderFolders();
      } else {
        const folder = this.folders.find(f => f.id === this.currentFolderId);
        this.els.foldersView.classList.add('hidden');
        this.els.previewsView.classList.remove('hidden');
        this.els.renameFolderBtn.style.display = 'inline-block';
        this.els.crumb.textContent = folder ? folder.name : 'Folder';
        this.renderPreviews();
      }
    },

    renderFolders() {
      const q = this.searchQuery;
      const folders = this.folders.filter(f => !q || f.name.toLowerCase().includes(q));
      const counts = {};
      this.previews.forEach(p => { counts[p.folderId] = (counts[p.folderId] || 0) + 1; });

      if (!folders.length) {
        this.els.foldersList.innerHTML = '<div class="empty-text">No folders yet. Tap New Folder to create with custom name.</div>';
        return;
      }
      this.els.foldersList.innerHTML = folders.map(f => `
        <div class="folder-item" data-folder-id="${f.id}">
          <div class="folder-icon">📁</div>
          <div class="folder-info">
            <div class="folder-name">${this.esc(f.name)}</div>
            <div class="folder-meta">${counts[f.id] || 0} GIF${(counts[f.id] || 0) === 1 ? '' : 's'} · saved ${f.time ? new Date(f.time).toLocaleDateString() : ''}</div>
          </div>
          <div class="folder-actions">
            <button class="mini-btn open" data-open-folder="${f.id}">Open</button>
            <button class="mini-btn del" data-del-folder="${f.id}">Delete</button>
          </div>
        </div>
      `).join('');

      this.els.foldersList.querySelectorAll('[data-open-folder]').forEach(b => {
        b.addEventListener('click', () => this.openFolder(Number(b.dataset.openFolder)));
      });
      this.els.foldersList.querySelectorAll('[data-del-folder]').forEach(b => {
        b.addEventListener('click', async () => {
          const id = Number(b.dataset.delFolder);
          const f = this.folders.find(x => x.id === id);
          if (!f) return;
          if (this.folders.length <= 1) {
            if (window.App?.toast) App.toast('Cannot delete the only folder.', 'error');
            return;
          }
          if (!confirm(`Delete folder "${f.name}" and its previews?`)) return;
          await IDB().deleteFolder(id);
          await this.load();
        });
      });
    },

    renderPreviews() {
      const q = this.searchQuery;
      let list = this.previews
        .filter(p => p.folderId === this.currentFolderId)
        .sort((a, b) => (b.time || 0) - (a.time || 0));
      if (q) {
        list = list.filter(p => (p.name || '').toLowerCase().includes(q));
      }

      if (!list.length) {
        this.els.previewsList.innerHTML = '<div class="empty-text">This folder is empty. Generate a GIF and save here.</div>';
        return;
      }

      this.els.previewsList.innerHTML = list.map(p => {
        const meta = p.meta || {};
        const checked = this.selectedIds.has(p.id);
        return `
          <div class="preview-item" data-preview-id="${p.id}" style="align-items:flex-start">
            ${this.batchMode ? `<input type="checkbox" data-sel-preview="${p.id}" ${checked ? 'checked' : ''} style="margin-top:4px;width:16px;height:16px;accent-color:#7b2ff7">` : ''}
            <div class="preview-info">
              <div class="preview-name">${this.esc(p.name)}</div>
              <div class="preview-meta">${Bitrate.formatBytes(p.size)} · ${meta.width || 0}×${meta.height || 0} · ${(meta.duration || 0).toFixed(2)}s · Loop ∞</div>
              <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:6px">
                <button class="mini-btn open" data-preview-play="${p.id}">👁 View Loop</button>
                <button class="mini-btn open" data-preview-edit="${p.id}">✂ Edit</button>
                <button class="mini-btn" data-preview-compress="${p.id}">🗜 Compress</button>
                <button class="mini-btn save" data-preview-gallery="${p.id}">📱 Gallery</button>
                <button class="mini-btn save" data-preview-download="${p.id}">⬇</button>
                <button class="mini-btn" data-preview-share="${p.id}">📤</button>
                <button class="mini-btn del" data-preview-del="${p.id}">Delete</button>
              </div>
            </div>
          </div>`;
      }).join('');

      this.els.previewsList.querySelectorAll('[data-sel-preview]').forEach(chk => {
        chk.addEventListener('change', () => {
          const id = Number(chk.dataset.selPreview);
          if (chk.checked) this.selectedIds.add(id); else this.selectedIds.delete(id);
          this.updateBatchCount();
        });
      });

      this.els.previewsList.querySelectorAll('[data-preview-play]').forEach(b => b.addEventListener('click', async () => {
        const p = await IDB().getPreview(Number(b.dataset.previewPlay));
        if (p) this.openPreviewModal(p);
      }));
      this.els.previewsList.querySelectorAll('[data-preview-edit]').forEach(b => b.addEventListener('click', async () => {
        const p = await IDB().getPreview(Number(b.dataset.previewEdit));
        if (!p) return;
        if (window.App?.navigateTo) App.navigateTo('workspace');
        if (root.GifsLabWorkspace) await root.GifsLabWorkspace.openGif(p.blob, 'editor');
      }));
      this.els.previewsList.querySelectorAll('[data-preview-compress]').forEach(b => b.addEventListener('click', async () => {
        const p = await IDB().getPreview(Number(b.dataset.previewCompress));
        if (!p) return;
        if (window.App?.navigateTo) App.navigateTo('compress');
        if (root.GifsLabCompressUI) await root.GifsLabCompressUI.loadFile(new File([p.blob], p.name, { type: 'image/gif' }));
      }));
      this.els.previewsList.querySelectorAll('[data-preview-download]').forEach(b => b.addEventListener('click', async () => {
        const p = await IDB().getPreview(Number(b.dataset.previewDownload));
        if (p && window.App?.downloadBlob) App.downloadBlob(p.blob, p.name);
      }));
      this.els.previewsList.querySelectorAll('[data-preview-gallery]').forEach(b => b.addEventListener('click', async () => {
        const p = await IDB().getPreview(Number(b.dataset.previewGallery));
        if (!p) return;
        if (root.GifsLabPhpBridge?.saveToGallery) {
          const res = await root.GifsLabPhpBridge.saveToGallery(p.blob, p.name);
          if (res?.ok && window.App?.toast) App.toast('Saved to Gallery: ' + (res.path || p.name), 'success');
        } else if (window.App?.downloadBlob) await App.downloadBlob(p.blob, p.name);
      }));
      this.els.previewsList.querySelectorAll('[data-preview-share]').forEach(b => b.addEventListener('click', async () => {
        const p = await IDB().getPreview(Number(b.dataset.previewShare));
        if (!p) return;
        if (window.App?.tryShare && App.tryShare(p.blob, p.name)) return;
        if (window.App?.toast) App.toast('Share not supported. Use Download.', 'error');
      }));
      this.els.previewsList.querySelectorAll('[data-preview-del]').forEach(b => b.addEventListener('click', async () => {
        const id = Number(b.dataset.previewDel);
        if (!confirm('Delete this GIF?')) return;
        await IDB().deletePreview(id);
        await this.load();
      }));
    },

    updateBatchCount() {
      if (this.els.batchCount) this.els.batchCount.textContent = `${this.selectedIds.size} selected`;
    },

    openPreviewModal(preview) {
      const url = URL.createObjectURL(preview.blob);
      let modal = $('libPreviewModal');
      if (!modal) {
        modal = document.createElement('div');
        modal.id = 'libPreviewModal';
        modal.className = 'modal-overlay hidden';
        modal.innerHTML = `
          <div class="modal-card">
            <h3 data-lib-modal-title>GIF Preview</h3>
            <div style="text-align:center;background:#0a0f18;border-radius:10px;padding:8px">
              <img data-lib-modal-img alt="Loop GIF" style="max-width:100%;max-height:300px;border-radius:8px">
            </div>
            <div style="font-size:12px;color:#8b9bb4;margin:8px 0" data-lib-modal-meta></div>
            <div class="modal-actions">
              <button class="btn btn-primary" data-lib-modal-dl>⬇ Download</button>
              <button class="btn btn-secondary" data-lib-modal-close>Close</button>
            </div>
          </div>`;
        document.body.appendChild(modal);
      }
      modal.classList.remove('hidden');
      modal.querySelector('[data-lib-modal-title]').textContent = preview.name || 'GIF Preview';
      modal.querySelector('[data-lib-modal-img]').src = url;
      modal.querySelector('[data-lib-modal-meta]').textContent =
        `${Bitrate.formatBytes(preview.size)} · ${preview.meta?.width || 0}×${preview.meta?.height || 0} · ${(preview.meta?.duration || 0).toFixed(2)}s · Loop ∞`;
      modal.querySelector('[data-lib-modal-dl]').onclick = () => {
        if (window.App?.downloadBlob) App.downloadBlob(preview.blob, preview.name);
      };
      modal.querySelector('[data-lib-modal-close]').onclick = () => {
        modal.classList.add('hidden');
        try { URL.revokeObjectURL(url); } catch (e) {}
      };
    },

    async exportBackup() {
      const folders = await IDB().getFolders();
      const previews = await IDB().getAllPreviews();
      const manifest = {
        app: 'GifsLab',
        version: 2,
        exportedAt: Date.now(),
        folders,
        previews: previews.map(p => ({
          id: p.id, folderId: p.folderId, name: p.name, size: p.size, meta: p.meta, time: p.time
        }))
      };
      const blob = new Blob([JSON.stringify(manifest, null, 2)], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'gifslab_backup_' + Date.now() + '.json';
      document.body.appendChild(a); a.click();
      setTimeout(() => { a.remove(); URL.revokeObjectURL(a.href); }, 1000);
    },

    async importBackup(data) {
      if (!data || !Array.isArray(data.folders)) throw new Error('Invalid backup file');
      const existingFolders = await IDB().getFolders();
      for (const f of data.folders) {
        if (!existingFolders.some(ef => ef.name === f.name)) {
          await IDB().createFolder(f.name);
        }
      }
    },

    esc(s) {
      return String(s || '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    }
  };

  root.GifsLabLibraryUI = LibraryUI;
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => LibraryUI.init());
  else setTimeout(() => LibraryUI.init(), 0);
})(window);
