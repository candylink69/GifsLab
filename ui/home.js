(function (root) {
  const $ = id => document.getElementById(id);
  const qsa = (sel, el = document) => Array.from(el.querySelectorAll(sel));

  const HomeUI = {
    els: {},

    init() {
      this.ensureDOM();
      this.bind();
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
      if (!$('homeGifVideoInput')) {
        const inp = document.createElement('input');
        inp.type = 'file';
        inp.id = 'homeGifVideoInput';
        inp.accept = 'image/gif';
        inp.style.display = 'none';
        screen.appendChild(inp);
      }
      if (!$('homeCompressInput')) {
        const inp = document.createElement('input');
        inp.type = 'file';
        inp.id = 'homeCompressInput';
        inp.accept = 'image/gif';
        inp.style.display = 'none';
        screen.appendChild(inp);
      }
    },

    bind() {
      const nav = (target) => {
        if (window.App && App.navigateTo) App.navigateTo(target);
        else if (window.GifsLabRouter) window.GifsLabRouter.go(target);
      };

      qsa('[data-home-action]').forEach(btn => {
        if (btn._bound) return;
        btn._bound = true;
        btn.addEventListener('click', () => {
          const act = btn.dataset.homeAction;
          if (act === 'video-to-gif') $('homeVideoInput')?.click();
          else if (act === 'gif-editor') $('homeGifInput')?.click();
          else if (act === 'camera-to-gif') {
            nav('camera');
            if (window.GifsLabCameraUI) window.GifsLabCameraUI.open();
          } else if (act === 'gif-to-video') {
            nav('gif-to-video');
            if (window.GifsLabGifToVideoUI) window.GifsLabGifToVideoUI.open();
          } else if (act === 'compress-gif') {
            nav('compress');
            if (window.GifsLabCompressUI) window.GifsLabCompressUI.open();
          } else if (act === 'images-to-gif') {
            nav('images-to-gif');
            if (window.GifsLabImagesToGifUI) window.GifsLabImagesToGifUI.open('images');
          } else if (act === 'gif-to-images') {
            nav('images-to-gif');
            if (window.GifsLabImagesToGifUI) window.GifsLabImagesToGifUI.open('gif');
          } else if (act === 'library') {
            nav('library');
          }
        });
      });

      // Direct card data-nav support (if index.html uses data-nav)
      qsa('#screen-home [data-nav]').forEach(btn => {
        if (btn._navBound) return;
        btn._navBound = true;
        btn.addEventListener('click', () => {
          const target = btn.dataset.nav;
          if (target === 'single' || target === 'video-to-gif' || target === 'workspace') $('homeVideoInput')?.click();
          else if (target === 'multi') $('homeVideoInput')?.click();
          else if (target === 'library') nav('library');
          else if (target === 'camera') { nav('camera'); window.GifsLabCameraUI?.open?.(); }
          else if (target === 'gif-to-video') { nav('gif-to-video'); window.GifsLabGifToVideoUI?.open?.(); }
          else if (target === 'compress') { nav('compress'); window.GifsLabCompressUI?.open?.(); }
          else if (target === 'images-to-gif') { nav('images-to-gif'); window.GifsLabImagesToGifUI?.open?.('images'); }
          else nav(target);
        });
      });

      const vInp = $('homeVideoInput');
      if (vInp && !vInp._bound) {
        vInp._bound = true;
        vInp.addEventListener('change', async (e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (!f) return;
          nav('workspace');
          if (window.GifsLabWorkspace) await window.GifsLabWorkspace.openVideo(f);
        });
      }

      const gInp = $('homeGifInput');
      if (gInp && !gInp._bound) {
        gInp._bound = true;
        gInp.addEventListener('change', async (e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (!f) return;
          nav('workspace');
          if (window.GifsLabWorkspace) await window.GifsLabWorkspace.openGif(f, 'editor');
        });
      }

      const gvInp = $('homeGifVideoInput');
      if (gvInp && !gvInp._bound) {
        gvInp._bound = true;
        gvInp.addEventListener('change', async (e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (!f) return;
          nav('gif-to-video');
          if (window.GifsLabGifToVideoUI) await window.GifsLabGifToVideoUI.loadFile(f);
        });
      }

      const cInp = $('homeCompressInput');
      if (cInp && !cInp._bound) {
        cInp._bound = true;
        cInp.addEventListener('change', async (e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (!f) return;
          nav('compress');
          if (window.GifsLabCompressUI) await window.GifsLabCompressUI.loadFile(f);
        });
      }
    },

    refresh() {
      if (window.GifsLabIDB && $('homeLibraryStats')) {
        window.GifsLabIDB.getAllPreviews().then(all => {
          $('homeLibraryStats').textContent = `${all.length} GIF${all.length === 1 ? '' : 's'} saved`;
        }).catch(() => {});
      }
    }
  };

  root.GifsLabHomeUI = HomeUI;
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => HomeUI.init());
  } else {
    setTimeout(() => HomeUI.init(), 0);
  }
})(window);
