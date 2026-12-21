(function (root) {
  const EditorToolsUI = {
    workspace: null,
    container: null,
    activeTool: 'transform',

    init(workspace) {
      this.workspace = workspace;
      return this;
    },

    render(toolName) {
      this.activeTool = toolName || 'transform';
      const panel = this.workspace?.toolPanelEl;
      if (!panel) return;
      const Ed = root.GifsLabEditorUI;
      if (!Ed || !Ed.state) return;
      const st = Ed.state;
      const ws = this.workspace;

      const commit = (rerender = false) => {
        Ed.pushHistory();
        Ed.renderPreview();
        ws.computeEstimate();
        ws.refreshInteractiveLayer?.();
        if (rerender) this.render(this.activeTool);
      };

      if (this.activeTool === 'transform') {
        const crop = st.crop || { x: 0, y: 0, w: 1, h: 1 };
        panel.innerHTML = `
          <div style="display:flex;flex-direction:column;gap:10px">
            <div style="display:flex;gap:6px;flex-wrap:wrap">
              <button type="button" class="mini-btn" data-mode="crop" style="padding:7px 10px;border-radius:8px;background:${Ed.uiMode === 'crop' ? '#132a3e' : '#182233'};border-color:${Ed.uiMode === 'crop' ? '#00d2ff' : '#2e3e5c'};color:${Ed.uiMode === 'crop' ? '#7dd3fc' : '#cbd5e1'}">✂ Manual Crop</button>
              <button type="button" class="mini-btn" data-mode="panzoom" style="padding:7px 10px;border-radius:8px;background:${Ed.uiMode === 'panzoom' ? '#132a3e' : '#182233'};border-color:${Ed.uiMode === 'panzoom' ? '#00d2ff' : '#2e3e5c'};color:${Ed.uiMode === 'panzoom' ? '#7dd3fc' : '#cbd5e1'}">✥ Pan / Zoom</button>
            </div>
            <div style="font-size:11px;color:#7dd3fc;background:#0d1424;border:1px solid #23314b;border-radius:8px;padding:7px 9px;line-height:1.45">
              ${Ed.uiMode === 'crop'
                ? '👉 Preview par crop box ke corners/edges drag karke manually crop karo. Andar drag karke box move karo.'
                : '👉 Preview par drag karke image pan karo. Pinch ya Zoom slider se zoom karo (live).'}
            </div>

            <div>
              <div style="font-size:12px;color:#8b9bb4;margin-bottom:6px">Aspect Ratio (Manual Crop ke saath)</div>
              <div style="display:flex;gap:6px;flex-wrap:wrap">
                ${['free', '1:1', '4:3', '16:9', '9:16'].map(a => `<button type="button" class="mini-btn" data-aspect="${a}" style="padding:6px 9px;border-radius:8px;border:1px solid #2e3e5c;background:${st.aspect === a ? '#132a3e' : '#182233'};color:${st.aspect === a ? '#7dd3fc' : '#cbd5e1'};font-size:11px">${a}</button>`).join('')}
              </div>
            </div>

            <div class="grid-2">
              <label style="font-size:11px;color:#8b9bb4">Crop W <span data-crop-wv>${Math.round(crop.w * 100)}%</span>
                <input type="range" data-crop-field="w" min="10" max="100" value="${Math.round(crop.w * 100)}" style="width:100%">
              </label>
              <label style="font-size:11px;color:#8b9bb4">Crop H <span data-crop-hv>${Math.round(crop.h * 100)}%</span>
                <input type="range" data-crop-field="h" min="10" max="100" value="${Math.round(crop.h * 100)}" style="width:100%">
              </label>
            </div>

            <div style="display:flex;gap:6px;flex-wrap:wrap">
              <button type="button" class="btn btn-secondary" data-rotate="90" style="width:auto;margin:0;padding:7px 10px;font-size:12px">↻ 90°</button>
              <button type="button" class="btn btn-secondary" data-rotate="180" style="width:auto;margin:0;padding:7px 10px;font-size:12px">↻ 180°</button>
              <button type="button" class="btn btn-secondary" data-rotate="-90" style="width:auto;margin:0;padding:7px 10px;font-size:12px">↺ 90°</button>
              <button type="button" class="btn btn-secondary" data-flip="h" style="width:auto;margin:0;padding:7px 10px;font-size:12px">⇋ Flip H</button>
              <button type="button" class="btn btn-secondary" data-flip="v" style="width:auto;margin:0;padding:7px 10px;font-size:12px">⇅ Flip V</button>
              <button type="button" class="btn btn-secondary" data-reset-crop style="width:auto;margin:0;padding:7px 10px;font-size:12px">Reset Crop</button>
            </div>

            <label style="font-size:11px;color:#8b9bb4">Zoom <span data-zoom-val>${(st.zoom || 1).toFixed(2)}x</span>
              <input type="range" data-zoom min="100" max="400" value="${Math.round((st.zoom || 1) * 100)}" style="width:100%">
            </label>
          </div>
        `;

        panel.querySelectorAll('[data-mode]').forEach(b => b.addEventListener('click', () => {
          Ed.uiMode = b.dataset.mode;
          Ed.renderPreview();
          ws.refreshInteractiveLayer();
          this.render('transform');
        }));

        panel.querySelectorAll('[data-aspect]').forEach(b => b.addEventListener('click', () => {
          const a = b.dataset.aspect;
          Ed.state.aspect = a;
          if (a !== 'free') {
            const media = ws.media || { width: 1280, height: 720 };
            const parts = a.split(':').map(Number);
            const ratio = parts[0] / parts[1];
            const srcRatio = media.width / media.height;
            let w = 1, h = 1;
            if (ratio > srcRatio) {
              w = 1;
              h = srcRatio / ratio;
            } else {
              h = 1;
              w = ratio / srcRatio;
            }
            w = Math.max(0.1, Math.min(1, w));
            h = Math.max(0.1, Math.min(1, h));
            Ed.state.crop = { x: (1 - w) / 2, y: (1 - h) / 2, w, h };
          }
          commit(true);
        }));

        panel.querySelectorAll('[data-crop-field]').forEach(inp => {
          inp.addEventListener('input', () => {
            const f = inp.dataset.cropField;
            let v = parseFloat(inp.value) / 100;
            v = Math.max(0.05, Math.min(1, v));
            const c = Ed.state.crop;
            if (f === 'w') c.w = Math.max(0.05, Math.min(1 - c.x, v));
            else if (f === 'h') c.h = Math.max(0.05, Math.min(1 - c.y, v));
            Ed.state.aspect = 'free';
            panel.querySelector('[data-crop-wv]') && (panel.querySelector('[data-crop-wv]').textContent = Math.round(c.w * 100) + '%');
            panel.querySelector('[data-crop-hv]') && (panel.querySelector('[data-crop-hv]').textContent = Math.round(c.h * 100) + '%');
            Ed.renderPreview();
            ws.refreshInteractiveLayer();
            ws.computeEstimate();
          });
          inp.addEventListener('change', () => {
            Ed.pushHistory();
            this.render('transform');
          });
        });

        panel.querySelectorAll('[data-rotate]').forEach(b => b.addEventListener('click', () => {
          Ed.state.rotate = ((Ed.state.rotate || 0) + Number(b.dataset.rotate) + 360) % 360;
          commit(true);
        }));
        panel.querySelectorAll('[data-flip]').forEach(b => b.addEventListener('click', () => {
          if (b.dataset.flip === 'h') Ed.state.flipH = !Ed.state.flipH;
          else Ed.state.flipV = !Ed.state.flipV;
          commit(true);
        }));
        panel.querySelector('[data-reset-crop]')?.addEventListener('click', () => {
          Ed.state.crop = { x: 0, y: 0, w: 1, h: 1 };
          Ed.state.aspect = 'free';
          Ed.state.zoom = 1;
          Ed.state.panX = 0;
          Ed.state.panY = 0;
          commit(true);
        });

        const zoomRange = panel.querySelector('[data-zoom]');
        zoomRange?.addEventListener('input', () => {
          Ed.state.zoom = Math.max(1, parseFloat(zoomRange.value) / 100);
          panel.querySelector('[data-zoom-val]').textContent = Ed.state.zoom.toFixed(2) + 'x';
          Ed.renderPreview();
        });
        zoomRange?.addEventListener('change', () => {
          Ed.pushHistory();
          ws.refreshInteractiveLayer();
          ws.computeEstimate();
        });
      }

      else if (this.activeTool === 'speed') {
        panel.innerHTML = `
          <div style="display:flex;flex-direction:column;gap:10px">
            <label style="font-size:12px;color:#8b9bb4">Playback Speed <span data-speed-val style="color:#7dd3fc;font-weight:600">${Number(st.speed || 1).toFixed(2)}x</span>
              <input type="range" data-speed min="25" max="300" step="5" value="${Math.round((st.speed || 1) * 100)}" style="width:100%">
            </label>
            <div style="display:flex;gap:8px;flex-wrap:wrap">
              <label class="check-row" style="display:flex;align-items:center;gap:6px;font-size:12px;color:#cbd5e1">
                <input type="checkbox" data-reverse ${st.reverse ? 'checked' : ''}> Reverse Playback
              </label>
              <label class="check-row" style="display:flex;align-items:center;gap:6px;font-size:12px;color:#cbd5e1">
                <input type="checkbox" data-boomerang ${st.boomerang ? 'checked' : ''}> Boomerang (Ping-Pong)
              </label>
            </div>
            <div style="font-size:11px;color:#7dd3fc">Speed/Reverse/Boomerang Play button daba ke live loop preview me turant dikhega.</div>
          </div>
        `;
        const sp = panel.querySelector('[data-speed]');
        sp?.addEventListener('input', () => {
          Ed.state.speed = Math.max(0.25, parseFloat(sp.value) / 100);
          panel.querySelector('[data-speed-val]').textContent = Ed.state.speed.toFixed(2) + 'x';
          if (ws.mode === 'video' && ws.videoEl) {
            try { ws.videoEl.playbackRate = Math.min(4, Ed.state.speed); } catch (e) {}
          }
          ws.computeEstimate();
        });
        sp?.addEventListener('change', () => {
          Ed.pushHistory();
          if (ws.playing) ws.restartPlaybackIfNeeded?.();
        });
        panel.querySelector('[data-reverse]')?.addEventListener('change', e => {
          Ed.state.reverse = e.target.checked;
          if (Ed.state.reverse) Ed.state.boomerang = false;
          commit(true);
          if (ws.playing) ws.togglePlay?.();
        });
        panel.querySelector('[data-boomerang]')?.addEventListener('change', e => {
          Ed.state.boomerang = e.target.checked;
          if (Ed.state.boomerang) Ed.state.reverse = false;
          commit(true);
          if (ws.playing) ws.togglePlay?.();
        });
      }

      else if (this.activeTool === 'color') {
        const f = st.filters;
        panel.innerHTML = `
          <div style="display:flex;flex-direction:column;gap:8px">
            ${[
              ['brightness', 'Brightness', 0, 200, f.brightness, '%'],
              ['contrast', 'Contrast', 0, 200, f.contrast, '%'],
              ['saturation', 'Saturation', 0, 200, f.saturation, '%'],
              ['hue', 'Hue', -180, 180, f.hue, '°'],
              ['blur', 'Blur', 0, 10, f.blur, 'px'],
              ['grayscale', 'Grayscale', 0, 100, f.grayscale, '%'],
              ['sepia', 'Sepia', 0, 100, f.sepia, '%']
            ].map(([key, label, min, max, val, unit]) => `
              <label style="font-size:11px;color:#8b9bb4">${label} <span data-filter-val="${key}">${val}${unit}</span>
                <input type="range" data-filter="${key}" min="${min}" max="${max}" value="${val}" style="width:100%">
              </label>
            `).join('')}
            <div style="display:flex;gap:6px;flex-wrap:wrap">
              ${['None', 'B&W', 'Sepia', 'Vivid', 'Invert'].map(p => `<button type="button" class="mini-btn" data-color-preset="${p}" style="padding:6px 8px;font-size:11px">${p}</button>`).join('')}
            </div>
          </div>
        `;
        panel.querySelectorAll('[data-filter]').forEach(inp => {
          inp.addEventListener('input', () => {
            const key = inp.dataset.filter;
            Ed.state.filters[key] = Number(inp.value);
            panel.querySelector(`[data-filter-val="${key}"]`).textContent = inp.value + (key === 'hue' ? '°' : (key === 'blur' ? 'px' : '%'));
            Ed.renderPreview();
          });
          inp.addEventListener('change', () => {
            Ed.pushHistory();
            ws.computeEstimate();
          });
        });
        panel.querySelectorAll('[data-color-preset]').forEach(b => b.addEventListener('click', () => {
          const p = b.dataset.colorPreset;
          const def = Ed.defaultEditState().filters;
          if (p === 'None') Ed.state.filters = { ...def };
          else if (p === 'B&W') Ed.state.filters = { ...def, saturation: 0 };
          else if (p === 'Sepia') Ed.state.filters = { ...def, sepia: 100, saturation: 80 };
          else if (p === 'Vivid') Ed.state.filters = { ...def, saturation: 150, contrast: 115 };
          else if (p === 'Invert') Ed.state.filters = { ...def, invert: 100 };
          commit(true);
        }));
      }

      else if (this.activeTool === 'frames') {
        const count = ws.mode === 'gif' && ws.decodedFrames ? ws.decodedFrames.length : Math.max(1, ws.trimState?.frameCount || 1);
        panel.innerHTML = `
          <div style="display:flex;flex-direction:column;gap:8px">
            <div style="font-size:12px;color:#8b9bb4">Total frames: <b style="color:#fff">${count}</b></div>
            <div style="display:flex;gap:6px;flex-wrap:wrap">
              <button type="button" class="mini-btn" data-frame-op="reverse">Reverse</button>
              <button type="button" class="mini-btn" data-frame-op="boomerang">Boomerang</button>
              <button type="button" class="mini-btn" data-frame-op="reset">Reset Order</button>
            </div>
            ${ws.mode === 'gif' && ws.decodedFrames ? `<div data-frame-list style="max-height:140px;overflow:auto;display:flex;flex-direction:column;gap:4px;font-size:11px"></div>` : ''}
          </div>
        `;
        const list = panel.querySelector('[data-frame-list]');
        if (list && ws.mode === 'gif' && ws.decodedFrames) {
          const order = Ed.state.frameOrder || ws.decodedFrames.map((_, i) => i);
          list.innerHTML = order.map((fi, pos) => `
            <div style="display:flex;align-items:center;justify-content:space-between;padding:4px 6px;background:#0d1320;border:1px solid #24314a;border-radius:6px">
              <span>#${pos + 1} (frame ${fi})</span>
              <span>
                <button type="button" class="mini-btn" data-move="${pos}:-1" style="padding:2px 6px">↑</button>
                <button type="button" class="mini-btn" data-move="${pos}:1" style="padding:2px 6px">↓</button>
                <button type="button" class="mini-btn del" data-del-frame="${fi}" style="padding:2px 6px">✕</button>
              </span>
            </div>
          `).join('');
          list.querySelectorAll('[data-move]').forEach(b => b.addEventListener('click', () => {
            const [posStr, dirStr] = b.dataset.move.split(':');
            const pos = Number(posStr), dir = Number(dirStr);
            const order = (Ed.state.frameOrder || ws.decodedFrames.map((_, i) => i)).slice();
            const np = pos + dir;
            if (np < 0 || np >= order.length) return;
            [order[pos], order[np]] = [order[np], order[pos]];
            Ed.state.frameOrder = order;
            ws.currentFrameIndex = order[0] || 0;
            commit(true);
          }));
          list.querySelectorAll('[data-del-frame]').forEach(b => b.addEventListener('click', () => {
            const fi = Number(b.dataset.delFrame);
            const order = (Ed.state.frameOrder || ws.decodedFrames.map((_, i) => i)).filter(x => x !== fi);
            if (!order.length) return;
            Ed.state.frameOrder = order;
            ws.currentFrameIndex = order[0] || 0;
            commit(true);
          }));
        }
        panel.querySelectorAll('[data-frame-op]').forEach(b => b.addEventListener('click', () => {
          const op = b.dataset.frameOp;
          if (op === 'reverse') {
            Ed.state.reverse = !Ed.state.reverse;
            Ed.state.boomerang = false;
          } else if (op === 'boomerang') {
            Ed.state.boomerang = !Ed.state.boomerang;
            Ed.state.reverse = false;
          } else if (op === 'reset') {
            Ed.state.frameOrder = null;
            Ed.state.reverse = false;
            Ed.state.boomerang = false;
          }
          commit(true);
        }));
      }

      else if (this.activeTool === 'overlay') {
        panel.innerHTML = `
          <div style="display:flex;flex-direction:column;gap:8px">
            <div style="display:flex;gap:6px">
              <input type="text" data-ov-text placeholder="Text / Sticker label" style="flex:1;padding:8px;border-radius:8px;border:1px solid #2b3952;background:#0d1320;color:#fff;font-size:12px">
              <input type="color" data-ov-color value="#ffffff" style="width:36px;height:36px;padding:0;border:none;background:none">
              <button type="button" class="mini-btn" data-add-text style="padding:8px 10px">Add</button>
            </div>
            <div style="font-size:11px;color:#7dd3fc">Add karke preview par text ko direct drag karke move karo (live).</div>
            <div style="display:flex;gap:6px;align-items:center">
              <input type="file" data-ov-image accept="image/*" style="font-size:11px;color:#cbd5e1">
            </div>
            <div data-ov-list style="display:flex;flex-direction:column;gap:4px;font-size:11px">
              ${(st.overlays || []).map((ov, i) => `
                <div style="display:flex;justify-content:space-between;align-items:center;padding:4px 6px;background:${Ed.selectedOverlayId === ov.id ? '#132a3e' : '#0d1320'};border:1px solid ${Ed.selectedOverlayId === ov.id ? '#00d2ff' : '#24314a'};border-radius:6px">
                  <span data-sel-ov="${i}" style="flex:1;cursor:pointer">${ov.type === 'text' ? '📝 ' + (ov.text || '').slice(0, 18) : '🖼️ Image'}</span>
                  <button type="button" class="mini-btn del" data-del-ov="${i}">✕</button>
                </div>`).join('')}
            </div>
            ${Ed.selectedOverlayId ? `
              <div style="display:flex;flex-direction:column;gap:6px;padding:6px;background:#0d1424;border:1px solid #23314b;border-radius:8px">
                <label style="font-size:11px;color:#8b9bb4">Size <span data-ov-size-val>${Math.round(((st.overlays.find(o => o.id === Ed.selectedOverlayId) || {}).size || 0.08) * 100)}%</span>
                  <input type="range" data-ov-size min="2" max="40" value="${Math.round(((st.overlays.find(o => o.id === Ed.selectedOverlayId) || {}).size || 0.08) * 100)}" style="width:100%">
                </label>
              </div>
            ` : ''}
          </div>
        `;
        panel.querySelector('[data-add-text]')?.addEventListener('click', () => {
          const txt = panel.querySelector('[data-ov-text]').value.trim();
          if (!txt) return;
          const color = panel.querySelector('[data-ov-color]').value || '#ffffff';
          Ed.state.overlays = Ed.state.overlays || [];
          const id = 'ov_' + Date.now();
          Ed.state.overlays.push({ id, type: 'text', text: txt, color, x: 0.5, y: 0.5, size: 0.08, bold: true, stroke: true });
          Ed.selectedOverlayId = id;
          commit(true);
        });
        panel.querySelector('[data-ov-image]')?.addEventListener('change', async e => {
          const file = e.target.files?.[0];
          if (!file) return;
          const bmp = await createImageBitmap(file);
          Ed.state.overlays = Ed.state.overlays || [];
          const id = 'ov_' + Date.now();
          Ed.state.overlays.push({ id, type: 'image', image: bmp, w: 0.25, h: 0.25, x: 0.5, y: 0.5, opacity: 1 });
          Ed.selectedOverlayId = id;
          commit(true);
        });
        panel.querySelectorAll('[data-sel-ov]').forEach(el => el.addEventListener('click', () => {
          const idx = Number(el.dataset.selOv);
          const ov = Ed.state.overlays[idx];
          if (!ov) return;
          Ed.selectedOverlayId = ov.id;
          commit(true);
         }));
        panel.querySelectorAll('[data-del-ov]').forEach(b => b.addEventListener('click', () => {
          const idx = Number(b.dataset.delOv);
          const ov = Ed.state.overlays[idx];
          if (ov && Ed.selectedOverlayId === ov.id) Ed.selectedOverlayId = null;
          Ed.state.overlays.splice(idx, 1);
          commit(true);
        }));
        panel.querySelector('[data-ov-size]')?.addEventListener('input', (e) => {
          const ov = (Ed.state.overlays || []).find(o => o.id === Ed.selectedOverlayId);
          if (!ov) return;
          ov.size = Math.max(0.02, parseFloat(e.target.value) / 100);
          panel.querySelector('[data-ov-size-val]').textContent = Math.round(ov.size * 100) + '%';
          Ed.renderPreview();
        });
      }

      else if (this.activeTool === 'redact') {
        panel.innerHTML = `
          <div style="display:flex;flex-direction:column;gap:8px">
            <div style="display:flex;gap:6px;align-items:center">
              <select data-redact-mode style="padding:7px;border-radius:8px;background:#0d1320;color:#fff;border:1px solid #2b3952;font-size:12px">
                <option value="pixelate">Pixelate</option>
                <option value="blur">Blur</option>
                <option value="black">Black Fill</option>
              </select>
            </div>
            <div style="font-size:11px;color:#7dd3fc">Preview par ungli/ mouse se rectangle drag karke redaction area draw karo (live).</div>
            <div data-redact-list style="display:flex;flex-direction:column;gap:4px;font-size:11px">
              ${(st.redactions || []).map((r, i) => `
                <div style="display:flex;justify-content:space-between;padding:4px 6px;background:#0d1320;border-radius:6px">
                  <span>${r.mode.toUpperCase()} · ${Math.round(r.x * 100)}%,${Math.round(r.y * 100)}% · ${Math.round(r.w * 100)}%×${Math.round(r.h * 100)}%</span>
                  <button type="button" class="mini-btn del" data-del-redact="${i}">✕</button>
                </div>`).join('')}
            </div>
          </div>
        `;
        panel.querySelectorAll('[data-del-redact]').forEach(b => b.addEventListener('click', () => {
          const idx = Number(b.dataset.delRedact);
          Ed.state.redactions.splice(idx, 1);
          commit(true);
        }));
      }
    }
  };

  root.GifsLabEditorToolsUI = EditorToolsUI;
})(window); 
