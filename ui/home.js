(function (root) {
  const $ = id => document.getElementById(id);
  const qsa = (sel, el = document) => Array.from(el.querySelectorAll(sel));

  const HomeUI = {
    _inited: false,

    init() {
      if (this._inited) return this;
      this._inited = true;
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
    },

    bind() {
      const nav = (target) => {
        if (window.App?.navigateTo) App.navigateTo(target);
      };

      qsa('[data-home-action]').forEach(btn => {
        if (btn._bound) return;
        btn._bound = true;

        btn.addEventListener('click', () => {
          const act = btn.dataset.homeAction;

          if (act === 'video-to-gif') {
            $('homeVideoInput')?.click();
          } else if (act === 'gif-editor') {
            $('homeGifInput')?.click();
          } else if (act === 'camera-to-gif') {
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
