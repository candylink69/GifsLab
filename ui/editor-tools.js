(function (root) {
  const $ = id => document.getElementById(id);

  /**
   * GifsLab Editor Tools Controller:
   * Renders per-tab panels (Transform, Speed, Color, Frames, Overlay, Redact)
   * and binds controls to GifsLabEditorUI + Workspace.
   */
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

      if (this.activeTool === 'transform') {
        panel.innerHTML = `
          <div class="tool-grid" style="display:flex;flex-direction:column;gap:10px">
            <div>
              <div class="tool-label" style="font-size:12px;color:#8b9bb4;margin-bottom:6px">Aspect / Crop</div>
              <div style="display:flex;gap:6px;flex-wrap:wrap">
                ${['free','1:1','4:3','16:9','9:16'].map(a => `<button type="button" class="mini-btn" data-aspect="${a}" style="padding:6px 9px;border-radius:8px;border:1px solid #2e3e5c;background:${st.aspect===a?'#132a3e':'#182233'};color:#cbd5e1;font-size:11px;cursor:pointer">${a}</button>`).join('')}
              </div>
            </div>
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">
              <label style="font-size:11px;color:#8b9bb4">Crop W <span data-crop-wv>${Math.round(st.crop.w*100)}%</span>
                <input type="range" data-crop-field="w" min="10" max="100" value="${Math.round(st.crop.w*100)}" style="width:100%">
              </label>
              <label style="font-size:11px;color:#8b9bb4">Crop H <span data-crop-hv>${Math.round(st.crop.h*100)}%</span>
                <input type="range" data-crop-field="h" min="10" max="100" value="${Math.round(st.crop.h*100)}" style="width:100%">
              </label>
              <label style="font-size:11px;color:#8b9bb4">Crop X <span data-crop-xv>${Math.round(st.crop.x*100)}%</span>
                <input type="range" data-crop-field="x" min="0" max="90" value="${Math.round(st.crop.x*100)}" style="width:100%">
              </label>
              <label style="font-size:11px;color:#8b9bb4">Crop Y <span data-crop-yv>${Math.round(st.crop.y*100)}%</span>
                <input type="range" data-crop-field="y" min="0" max="90" value="${Math.round(st.crop.y*100)}" style="width:100%">
              </label>
            </div>
            <div style="display:flex;gap:6px;flex-wrap:wrap">
              <button type="button" class="btn btn-secondary" data-rotate="90" style="width:auto;margin:0;padding:7px 10px;font-size:12px">↻ 90°</button>
              <button type="button" class="btn btn-secondary" data-rotate="180" style="width:auto;margin:0;padding:7px 10px;font-size:12px">↻ 180°</button>
              <button type="button" class="btn btn-secondary" data-rotate="-90" style="width:auto;margin:0;padding:7px 10px;font-size:12px">↺ 90°</button>
              <button type="button" class="btn btn-secondary" data-flip="h" style="width:auto;margin:0;padding:7px 10px;font-size:12px">⇋ Flip H</button>
              <button type="button" class="btn btn-secondary" data-flip="v" style="width:auto;margin:0;padding:7px 10px;font-size:12px">⇅ Flip V</button>
            </div>
            <label style="font-size:11px;color:#8b9bb4">Zoom <span data-zoom-val>${(st.zoom||1).toFixed(2)}x</span>
              <input type="range" data-zoom min="1" max="400" value="${Math.round((st.zoom||1)*100)}" style="width:100%">
            </label>
          </div>
        `;
        panel.querySelectorAll('[data-aspect]').forEach(b => b.addEventListener('click', () => {
          const a = b.dataset.aspect;
          Ed.state.aspect = a;
          if (a !== 'free') {
            const parts = a.split(':').map(Number);
            const ratio = parts[0] / parts[1];
            // adjust normalized crop to ratio relative to media
            const media = this.workspace.media || { width: 1, height: 1 };
            const mediaRatio = media.width / media.height;
            let cw = 1, ch = 1;
            if (ratio > mediaRatio) ch = mediaRatio / ratio;
            else cw = ratio / mediaRatio;
            Ed.state.crop = { x: (1 - cw) / 2, y: (1 - ch) / 2, w: cw, h: ch };
          }
          Ed.pushHistory(); Ed.renderPreview(); this.render('transform'); this.workspace.computeEstimate();
        }));

        panel.querySelectorAll('[data-crop-field]').forEach(inp => {
          inp.addEventListener('input', () => {
            const f = inp.dataset.cropField;
            let v = parseFloat(inp.value) / 100;
            v = Math.max(0, Math.min(1, v));
            const c = Ed.state.crop;
            if (f === 'w') c.w = Math.max(0.1, Math.min(1 - c.x, v));
            else if (f === 'h') c.h = Math.max(0.1, Math.min(1 - c.y, v));
            else if (f === 'x') c.x = Math.max(0, Math.min(1 - c.w, v));
            else if (f === 'y') c.y = Math.max(0, Math.min(1 - c.h, v));
            Ed.renderPreview();
            this.workspace.computeEstimate();
          });
          inp.addEventListener('change', () => Ed.pushHistory());
        });

        panel.querySelectorAll('[data-rotate]').forEach(b => b.addEventListener('click', () => {
          Ed.state.rotate = ((Ed.state.rotate || 0) + Number(b.dataset.rotate) + 360) % 360;
          Ed.pushHistory(); Ed.renderPreview(); this.workspace.computeEstimate();
        }));
        panel.querySelectorAll('[data-flip]').forEach(b => b.addEventListener('click', () => {
          if (b.dataset.flip === 'h') Ed.state.flipH = !Ed.state.flipH;
          else Ed.state.flipV = !Ed.state.flipV;
          Ed.pushHistory(); Ed.renderPreview();
        }));
        const zoomRange = panel.querySelector('[data-zoom]');
        zoomRange?.addEventListener('input', () => {
          Ed.state.zoom = Math.max(1, parseFloat(zoomRange.value) / 100);
          panel.querySelector('[data-zoom-val]').textContent = Ed.state.zoom.toFixed(2) + 'x';
          Ed.renderPreview();
        });
        zoomRange?.addEventListener('change', () => Ed.pushHistory());
      }

      else if (this.activeTool === 'speed') {
        panel.innerHTML = `
          <div style="display:flex;flex-direction:column;gap:10px">
            <label style="font-size:12px;color:#8b9bb4">Playback Speed <span data-speed-val style="color:#7dd3fc;font-weight:600">${Number(st.speed||1).toFixed(2)}x</span>
              <input type="range" data-speed min="25" max="300" step="5" value="${Math.round((st.speed||1)*100)}" style="width:100%">
            </label>
            <div style="display:flex;gap:8px;flex-wrap:wrap">
              <label class="check-row" style="display:flex;align-items:center;gap:6px;font-size:12px;color:#cbd5e1">
                <input type="checkbox" data-reverse ${st.reverse?'checked':''}> Reverse
              </label>
              <label class="check-row" style="display:flex;align-items:center;gap:6px;font-size:12px;color:#cbd5e1">
                <input type="checkbox" data-boomerang ${st.boomerang?'checked':''}> Boomerang (Ping-Pong)
              </label>
            </div>
          </div>
        `;
        const sp = panel.querySelector('[data-speed]');
        sp?.addEventListener('input', () => {
          Ed.state.speed = Math.max(0.25, parseFloat(sp.value) / 100);
          panel.querySelector('[data-speed-val]').textContent = Ed.state.speed.toFixed(2) + 'x';
          this.workspace.computeEstimate();
        });
        sp?.addEventListener('change', () => Ed.pushHistory());
        panel.querySelector('[data-reverse]')?.addEventListener('change', e => {
          Ed.state.reverse = e.target.checked; Ed.pushHistory(); this.workspace.computeEstimate();
        });
        panel.querySelector('[data-boomerang]')?.addEventListener('change', e => {
          Ed.state.boomerang = e.target.checked; Ed.pushHistory(); this.workspace.computeEstimate();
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
              ['hue', 'Hue', -180, 180, f.hue, '°']
            ].map(([key, label, min, max, val, unit]) => `
              <label style="font-size:11px;color:#8b9bb4">${label} <span data-filter-val="${key}">${val}${unit}</span>
                <input type="range" data-filter="${key}" min="${min}" max="${max}" value="${val}" style="width:100%">
              </label>
            `).join('')}
            <div style="display:flex;gap:6px;flex-wrap:wrap">
              ${['None','B&W','Sepia','Vivid','Invert'].map(p => `<button type="button" class="mini-btn" data-color-preset="${p}" style="padding:6px 8px;font-size:11px">${p}</button>`).join('')}
            </div>
          </div>
        `;
        panel.querySelectorAll('[data-filter]').forEach(inp => {
          inp.addEventListener('input', () => {
            const key = inp.dataset.filter;
            Ed.state.filters[key] = Number(inp.value);
            panel.querySelector(`[data-filter-val="${key}"]`).textContent = inp.value + (key === 'hue' ? '°' : '%');
            Ed.renderPreview();
          });
          inp.addEventListener('change', () => Ed.pushHistory());
        });
        panel.querySelectorAll('[data-color-preset]').forEach(b => b.addEventListener('click', () => {
          const p = b.dataset.colorPreset;
          const def = Ed.defaultEditState().filters;
          if (p === 'None') Ed.state.filters = { ...def };
          else if (p === 'B&W') Ed.state.filters = { ...def, saturation: 0 };
          else if (p === 'Sepia') Ed.state.filters = { ...def, sepia: 100, saturation: 80 };
          else if (p === 'Vivid') Ed.state.filters = { ...def, saturation: 150, contrast: 115 };
          else if (p === 'Invert') Ed.state.filters = { ...def, invert: 100 };
          Ed.pushHistory(); Ed.renderPreview(); this.render('color');
        }));
      }

      else if (this.activeTool === 'frames') {
        const ws = this.workspace;
        const count = ws.mode === 'gif' && ws.decodedFrames ? ws.decodedFrames.length : Math.max(1, ws.trimState?.frameCount || 1);
        panel.innerHTML = `
          <div style="display:flex;flex-direction:column;gap:8px">
            <div style="font-size:12px;color:#8b9bb4">Total frames: <b style="color:#fff">${count}</b></div>
            <div style="display:flex;gap:6px;flex-wrap:wrap">
              <button type="button" class="mini-btn" data-frame-op="reverse">Reverse Order</button>
              <button type="button" class="mini-btn" data-frame-op="duplicate-last">Duplicate Last</button>
              <button type="button" class="mini-btn" data-frame-op="delete-last">Delete Last</button>
              <button type="button" class="mini-btn" data-frame-op="reset">Reset Order</button>
            </div>
            <div data-frame-list style="max-height:140px;overflow:auto;display:flex;flex-direction:column;gap:4px;font-size:11px"></div>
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
            Ed.pushHistory(); this.render('frames'); ws.computeEstimate();
          }));
          list.querySelectorAll('[data-del-frame]').forEach(b => b.addEventListener('click', () => {
            const fi = Number(b.dataset.delFrame);
            const order = (Ed.state.frameOrder || ws.decodedFrames.map((_, i) => i)).filter(x => x !== fi);
            Ed.state.frameOrder = order;
            Ed.pushHistory(); this.render('frames'); ws.computeEstimate();
          }));
        }
        panel.querySelectorAll('[data-frame-op]').forEach(b => b.addEventListener('click', () => {
          const op = b.dataset.frameOp;
          if (op === 'reverse' && ws.mode === 'gif' && ws.decodedFrames) {
            Ed.state.frameOrder = (Ed.state.frameOrder || ws.decodedFrames.map((_, i) => i)).slice().reverse();
          } else if (op === 'reset') {
            Ed.state.frameOrder = null;
          } else if (ws.mode === 'gif' && ws.decodedFrames) {
            const order = (Ed.state.frameOrder || ws.decodedFrames.map((_, i) => i)).slice();
            if (op === 'duplicate-last' && order.length) order.push(order[order.length - 1]);
            if (op === 'delete-last' && order.length > 1) order.pop();
            Ed.state.frameOrder = order;
          }
          Ed.pushHistory(); this.render('frames'); ws.computeEstimate();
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
            <div style="display:flex;gap:6px;align-items:center">
              <input type="file" data-ov-image accept="image/*" style="font-size:11px;color:#cbd5e1">
            </div>
            <div data-ov-list style="display:flex;flex-direction:column;gap:4px;font-size:11px">
              ${(st.overlays||[]).map((ov, i) => `
                <div style="display:flex;justify-content:space-between;padding:4px 6px;background:#0d1320;border-radius:6px">
                  <span>${ov.type === 'text' ? '📝 ' + (ov.text||'').slice(0,18) : '🖼️ Image'} @ ${Math.round((ov.x||0.5)*100)}%,${Math.round((ov.y||0.5)*100)}%</span>
                  <button type="button" class="mini-btn del" data-del-ov="${i}">✕</button>
                </div>`).join('')}
            </div>
          </div>
        `;
        panel.querySelector('[data-add-text]')?.addEventListener('click', () => {
          const txt = panel.querySelector('[data-ov-text]').value.trim();
          if (!txt) return;
          const color = panel.querySelector('[data-ov-color]').value || '#ffffff';
          Ed.state.overlays = Ed.state.overlays || [];
          Ed.state.overlays.push({ id: 'ov_' + Date.now(), type: 'text', text: txt, color, x: 0.5, y: 0.85, size: 0.08, bold: true });
          Ed.pushHistory(); Ed.renderPreview(); this.render('overlay');
        });
        panel.querySelector('[data-ov-image]')?.addEventListener('change', async e => {
          const file = e.target.files?.[0];
          if (!file) return;
          const bmp = await createImageBitmap(file);
          Ed.state.overlays = Ed.state.overlays || [];
          Ed.state.overlays.push({ id: 'ov_' + Date.now(), type: 'image', image: bmp, w: 0.25, h: 0.25, x: 0.5, y: 0.5, opacity: 1 });
          Ed.pushHistory(); Ed.renderPreview(); this.render('overlay');
        });
        panel.querySelectorAll('[data-del-ov]').forEach(b => b.addEventListener('click', () => {
          const idx = Number(b.dataset.delOv);
          Ed.state.overlays.splice(idx, 1);
          Ed.pushHistory(); Ed.renderPreview(); this.render('overlay');
        }));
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
              <button type="button" class="mini-btn" data-add-redact-center style="padding:8px 10px">Add Center Region</button>
            </div>
            <div data-redact-list style="display:flex;flex-direction:column;gap:4px;font-size:11px">
              ${(st.redactions||[]).map((r, i) => `
                <div style="display:flex;justify-content:space-between;padding:4px 6px;background:#0d1320;border-radius:6px">
                  <span>${r.mode.toUpperCase()} · ${Math.round(r.x*100)}%,${Math.round(r.y*100)}% · ${Math.round(r.w*100)}%×${Math.round(r.h*100)}%</span>
                  <button type="button" class="mini-btn del" data-del-redact="${i}">✕</button>
                </div>`).join('')}
            </div>
          </div>
        `;
        panel.querySelector('[data-add-redact-center]')?.addEventListener('click', () => {
          const mode = panel.querySelector('[data-redact-mode]').value;
          Ed.state.redactions = Ed.state.redactions || [];
          Ed.state.redactions.push({ id: 'rd_' + Date.now(), mode, x: 0.3, y: 0.35, w: 0.4, h: 0.3 });
          Ed.pushHistory(); Ed.renderPreview(); this.render('redact');
        });
        panel.querySelectorAll('[data-del-redact]').forEach(b => b.addEventListener('click', () => {
          const idx = Number(b.dataset.delRedact);
          Ed.state.redactions.splice(idx, 1);
          Ed.pushHistory(); Ed.renderPreview(); this.render('redact');
        }));
      }
    }
  };

  root.GifsLabEditorToolsUI = EditorToolsUI;
})(window);
