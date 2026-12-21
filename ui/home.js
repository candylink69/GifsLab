(function (root) {
  const $ = id => document.getElementById(id);
  const qsa = (sel, el = document) => Array.from(el.querySelectorAll(sel));

  const HomeUI = {
    _inited: false,
    _bound: false,

    init() {
      if (this._inited) return this;
      this._inited = true;

      this.ensureDOM();
      this.bind();
      this.refresh();

      // Library stats ko screen-home active hone par refresh karo
      window.addEventListener('popstate', () => {
        if ((window.App && window.App.currentScreen === 'home')) this.refresh();
      });

      return this;
    },

    ensureDOM() {
      const screen = $('screen-home');
      if (!screen) return;

      if (!$('homeVideoInput')) {
        const inp = document.createElement('input');
        inp.type = 'file';
        inp.id = 'homeVideoInput';
        inp.accept = 'video/*';
        inp.style.display = 'none';
        screen.appendChild(inp);
      }

      if (!$('homeGifInput')) {
        const inp = document.createElement('input');
        inp.type = 'file';
        inp.id = 'homeGifInput';
        inp.accept = 'image/gif';
        inp.style.display = 'none';
        screen.appendChild(inp);
      }
    },

    go(target) {
      if (window.App && typeof window.App.navigateTo === 'function') {
        window.App.navigateTo(target);
      } else {
        // Fallback agar App late load ho
        qsa('.screen').forEach(s => s.classList.remove('active'));
        const el = $('screen-' + target);
        if (el) el.classList.add('active');
      }
    },

    ensureModuleInit(name) {
      const map = {
        Workspace: window.GifsLabWorkspace,
        Camera: window.GifsLabCameraUI,
        GifToVideo: window.GifsLabGifToVideoUI,
        Compress: window.GifsLabCompressUI,
        ImagesToGif: window.GifsLabImagesToGifUI,
        Library: window.GifsLabLibraryUI
      };
      const mod = map[name];
      if (mod && typeof mod.init === 'function') {
        try { mod.init(); } catch (e) {}
      }
      return mod;
    },

    async handleVideoFile(file) {
      if (!file) return;
      this.go('workspace');
      await new Promise(r => setTimeout(r, 30));
      const ws = this.ensureModuleInit('Workspace');
      if (ws && typeof ws.openVideo === 'function') {
        await ws.openVideo(file);
      } else {
        if (window.App?.toast) App.toast('Workspace module not loaded', 'error');
      }
    },

    async handleGifFile(file) {
      if (!file) return;
      this.go('workspace');
      await new Promise(r => setTimeout(r, 30));
      const ws = this.ensureModuleInit('Workspace');
      if (ws && typeof ws.openGif === 'function') {
        await ws.openGif(file, 'editor');
      } else {
        if (window.App?.toast) App.toast('Workspace module not loaded', 'error');
      }
    },

    bind() {
      if (this._bound) return;
      this._bound = true;

      // 1. Saare home buttons bind karo
      qsa('#screen-home [data-home-action]').forEach(btn => {
        if (btn._homeBound) return;
        btn._homeBound = true;

        btn.addEventListener('click', (e) => {
          // data-nav wala duplicate handler block karo
          e.stopPropagation();

          const act = btn.dataset.homeAction;

          switch (act) {
            case 'video-to-gif':
              $('homeVideoInput')?.click();
              break;

            case 'gif-editor':
              $('homeGifInput')?.click();
              break;

            case 'camera-to-gif': {
              this.go('camera');
              const cam = this.ensureModuleInit('Camera');
              if (cam && typeof cam.open === 'function') cam.open();
              break;
            }

            case 'gif-to-video': {
              this.go('gif-to-video');
              const gtv = this.ensureModuleInit('GifToVideo');
              if (gtv && typeof gtv.open === 'function') gtv.open();
              break;
            }

            case 'compress-gif': {
              this.go('compress');
              const cmp = this.ensureModuleInit('Compress');
              if (cmp && typeof cmp.open === 'function') cmp.open();
              break;
            }

            case 'images-to-gif': {
              this.go('images-to-gif');
              const itg = this.ensureModuleInit('ImagesToGif');
              if (itg && typeof itg.open === 'function') itg.open('images');
              break;
            }

            case 'gif-to-images': {
              this.go('images-to-gif');
              const itg2 = this.ensureModuleInit('ImagesToGif');
              if (itg2 && typeof itg2.open === 'function') itg2.open('gif');
              break;
            }

            case 'library':
              this.go('library');
              this.ensureModuleInit('Library');
              if (window.GifsLabLibraryUI?.load) window.GifsLabLibraryUI.load();
              break;

            default:
              break;
          }
        }, true); // capture phase me pehle chale
      });

      // 2. Video input change
      const vInp = $('homeVideoInput');
      if (vInp && !vInp._homeInputBound) {
        vInp._homeInputBound = true;
        vInp.addEventListener('change', async (e) => {
          const f = e.target.files && e.target.files[0];
          e.target.value = '';
          if (!f) return;
          await this.handleVideoFile(f);
        });
      }

      // 3. GIF input change
      const gInp = $('homeGifInput');
      if (gInp && !gInp._homeInputBound) {
        gInp._homeInputBound = true;
        gInp.addEventListener('change', async (e) => {
          const f = e.target.files && e.target.files[0];
          e.target.value = '';
          if (!f) return;
          await this.handleGifFile(f);
        });
      }
    },

    refresh() {
      const stats = $('homeLibraryStats');
      if (!stats) return;
      const db = window.GifsLabIDB || window.GifsLabDB || window.EngineDB;
      if (!db || typeof db.getAllPreviews !== 'function') {
        stats.textContent = 'Library ready';
        return;
      }
      db.getAllPreviews().then(all => {
        const n = Array.isArray(all) ? all.length : 0;
        stats.textContent = `${n} GIF${n === 1 ? '' : 's'} saved`;
      }).catch(() => {
        stats.textContent = 'Library ready';
      });
    }
  };

  root.GifsLabHomeUI = HomeUI;

  // Auto-init safely (App.init se pehle ya baad me, dono case me)
  const boot = () => {
    if (document.getElementById('screen-home')) {
      HomeUI.init();
    }
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    setTimeout(boot, 0);
  }
})(window);
